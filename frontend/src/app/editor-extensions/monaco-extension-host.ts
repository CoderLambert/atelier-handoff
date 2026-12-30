/**
 * @file 提供宿主 MonacoExtensionHost 单例生命周期管理器。
 * @implementation 统一编排全部内置前端扩展的热启停与设置变更派发，监听 EditorExtensionsClientStore 快照变化并在停用时完整 dispose 释放监听。
 * @updated 2026-12-30T08:12:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '@components/code/monaco/monaco-runtime';
import type {
  EditorExtensionsSnapshot,
  ValidatedPluginEditorExtension,
} from '@shared/editor-extensions';
import { getModelLspContext } from '@components/code/monaco-lsp-bridge';
import type {
  MonacoClientExtension,
  MonacoExtensionActivationContext,
} from '@components/code/extensions/types';
import { emmetExtension } from '@components/code/extensions/emmet';
import { jsxAutoCloseExtension } from '@components/code/extensions/jsx-auto-close';
import { pathIntellisenseExtension } from '@components/code/extensions/path-intellisense';
import { tailwindCssExtension } from '@components/code/extensions/tailwindcss';
import { todoHighlightExtension } from '@components/code/extensions/todo-highlight';
import { jsonSchemasExtension } from '@components/code/extensions/json-schemas';
import { inlineGitBlameExtension } from '@components/code/extensions/inline-git-blame';
import { markdownEditingExtension } from '@components/code/extensions/markdown-editing';
import { materializeContributedEditorExtension } from '@components/code/extensions/contributed-extensions';
import { syncMonacoBuiltinFormattingCoordination } from '@components/code/monaco-mode-coordinator';
import { subscribeEditorExtensionsSnapshot } from './store';
import { subscribeContributedEditorExtensions } from './contributed-store';
import {
  createDynamicSnippetsExtension,
  DYNAMIC_SNIPPETS_EXTENSION_ID,
} from './snippet-coordinator';

type SettingsListener = (next: Readonly<Record<string, unknown>>) => void;
type EditorMountCallback = (editor: Monaco.editor.IStandaloneCodeEditor) => Monaco.IDisposable;

interface ActiveExtensionRecord {
  readonly extension: MonacoClientExtension;
  mainDisposable: Monaco.IDisposable;
  readonly mountCallbacks: Set<EditorMountCallback>;
  readonly editorDisposables: Map<Monaco.editor.IStandaloneCodeEditor, Set<Monaco.IDisposable>>;
  readonly settingsListeners: Set<SettingsListener>;
  settings: Readonly<Record<string, unknown>>;
  settingsSignature: string;
}

const DEFAULT_CLIENT_EXTENSIONS: readonly MonacoClientExtension[] = [
  emmetExtension,
  jsxAutoCloseExtension,
  pathIntellisenseExtension,
  tailwindCssExtension,
  todoHighlightExtension,
  jsonSchemasExtension,
  inlineGitBlameExtension,
  markdownEditingExtension,
];

function serializeSettings(settings: Readonly<Record<string, unknown>>): string {
  try {
    return JSON.stringify(settings);
  } catch {
    return '{}';
  }
}

export class MonacoExtensionHost {
  private readonly registry = new Map<string, MonacoClientExtension>();
  private readonly active = new Map<string, ActiveExtensionRecord>();
  private readonly mountedEditors = new Set<Monaco.editor.IStandaloneCodeEditor>();
  private readonly contributedIds = new Set<string>();
  private contributedBindCount = 0;
  private unsubscribeContributed: (() => void) | null = null;
  private contributedDisposable: Monaco.IDisposable | null = null;
  private readonly getModelContextFn: MonacoExtensionActivationContext['getActiveModelContext'];
  private latestSnapshot: EditorExtensionsSnapshot | null = null;

  constructor(
    extensions: readonly MonacoClientExtension[] = DEFAULT_CLIENT_EXTENSIONS,
    getModelContextFn: MonacoExtensionActivationContext['getActiveModelContext'] = getModelLspContext,
  ) {
    for (const ext of extensions) {
      this.registry.set(ext.id, ext);
    }
    if (!this.registry.has(DYNAMIC_SNIPPETS_EXTENSION_ID)) {
      this.registry.set(DYNAMIC_SNIPPETS_EXTENSION_ID, createDynamicSnippetsExtension());
    }
    this.getModelContextFn = getModelContextFn;
  }

  getActiveExtensionIds(): readonly string[] {
    return [...this.active.keys()];
  }

  isExtensionActive(extensionId: string): boolean {
    return this.active.has(extensionId);
  }

  getLatestSnapshot(): EditorExtensionsSnapshot | null {
    return this.latestSnapshot;
  }

  registerEditor(editor: Monaco.editor.IStandaloneCodeEditor): Monaco.IDisposable {
    this.mountedEditors.add(editor);
    for (const record of this.active.values()) {
      this.mountEditorForRecord(record, editor);
    }
    return {
      dispose: () => {
        this.mountedEditors.delete(editor);
        for (const record of this.active.values()) {
          this.disposeEditorForRecord(record, editor);
        }
      },
    };
  }

  syncSnapshot(monaco: PrunedMonaco, snapshot: EditorExtensionsSnapshot): void {
    this.latestSnapshot = snapshot;
    syncMonacoBuiltinFormattingCoordination(monaco, snapshot);
    if (!this.active.has(DYNAMIC_SNIPPETS_EXTENSION_ID)) {
      const dyn = this.registry.get(DYNAMIC_SNIPPETS_EXTENSION_ID);
      if (dyn) this.activate(monaco, dyn, {});
    }
    const desiredMap = new Map<
      string,
      { readonly enabled: boolean; readonly settings: Readonly<Record<string, unknown>> }
    >();
    for (const ext of snapshot.items) {
      if (this.registry.has(ext.manifest.id)) {
        const isAvailable =
          !ext.manifest.installable ||
          ext.installState === 'installed' ||
          ext.installState === 'workspace-local';
        desiredMap.set(ext.manifest.id, {
          enabled: ext.effectiveEnabled && isAvailable,
          settings: ext.effectiveSettings,
        });
      }
    }

    // Deactivate catalog extensions that are no longer enabled (preserve dynamic plugin:* contributions).
    for (const id of [...this.active.keys()]) {
      if (id === DYNAMIC_SNIPPETS_EXTENSION_ID || this.contributedIds.has(id)) continue;
      const desired = desiredMap.get(id);
      if (!desired || !desired.enabled) {
        this.deactivate(id);
      }
    }

    // Activate newly enabled extensions or update settings on already active ones.
    for (const [id, desired] of desiredMap.entries()) {
      if (!desired.enabled) continue;
      const existing = this.active.get(id);
      if (existing) {
        const nextSig = serializeSettings(desired.settings);
        if (nextSig !== existing.settingsSignature) {
          existing.settings = desired.settings;
          existing.settingsSignature = nextSig;
          for (const listener of [...existing.settingsListeners]) {
            try {
              listener(desired.settings);
            } catch {
              // Isolate listener failure.
            }
          }
        }
        continue;
      }

      const extension = this.registry.get(id);
      if (extension) {
        this.activate(monaco, extension, desired.settings);
      }
    }
  }

  bindProject(monaco: PrunedMonaco, projectId?: string | null): Monaco.IDisposable {
    const unsubscribe = subscribeEditorExtensionsSnapshot(projectId, (snapshot) => {
      this.syncSnapshot(monaco, snapshot);
    });
    this.contributedBindCount += 1;
    if (this.contributedBindCount === 1 && !this.unsubscribeContributed) {
      this.unsubscribeContributed = subscribeContributedEditorExtensions((all) => {
        this.contributedDisposable?.dispose();
        this.contributedDisposable =
          all.length > 0 ? this.registerContributedExtensions(monaco, all) : null;
      });
    }
    let disposed = false;
    return {
      dispose: () => {
        if (disposed) return;
        disposed = true;
        unsubscribe();
        this.contributedBindCount = Math.max(0, this.contributedBindCount - 1);
        if (this.contributedBindCount === 0) {
          this.unsubscribeContributed?.();
          this.unsubscribeContributed = null;
          this.contributedDisposable?.dispose();
          this.contributedDisposable = null;
        }
      },
    };
  }

  registerContributedExtensions(
    monaco: PrunedMonaco,
    contributions: readonly ValidatedPluginEditorExtension[],
  ): Monaco.IDisposable {
    const mountedIds: string[] = [];
    for (const item of contributions) {
      const ext = materializeContributedEditorExtension(item);
      if (!ext) continue;
      if (this.active.has(ext.id)) {
        this.deactivate(ext.id);
      }
      this.registry.set(ext.id, ext);
      this.contributedIds.add(ext.id);
      this.activate(monaco, ext, {});
      mountedIds.push(ext.id);
    }
    return {
      dispose: () => {
        for (const id of mountedIds) {
          this.unregisterContributedExtension(id);
        }
      },
    };
  }

  unregisterContributedExtension(qualifiedId: string): void {
    this.contributedIds.delete(qualifiedId);
    this.deactivate(qualifiedId);
    this.registry.delete(qualifiedId);
  }

  disposeAll(): void {
    for (const id of [...this.active.keys()]) {
      this.deactivate(id);
    }
    this.unsubscribeContributed?.();
    this.unsubscribeContributed = null;
    this.contributedDisposable?.dispose();
    this.contributedDisposable = null;
    this.contributedBindCount = 0;
    this.contributedIds.clear();
    this.mountedEditors.clear();
  }

  private activate(
    monaco: PrunedMonaco,
    extension: MonacoClientExtension,
    initialSettings: Readonly<Record<string, unknown>>,
  ): void {
    const mountCallbacks = new Set<EditorMountCallback>();
    const editorDisposables = new Map<
      Monaco.editor.IStandaloneCodeEditor,
      Set<Monaco.IDisposable>
    >();
    const settingsListeners = new Set<SettingsListener>();

    const record: ActiveExtensionRecord = {
      extension,
      mainDisposable: { dispose() {} },
      mountCallbacks,
      editorDisposables,
      settingsListeners,
      settings: initialSettings,
      settingsSignature: serializeSettings(initialSettings),
    };

    const ctx: MonacoExtensionActivationContext = {
      monaco,
      getActiveModelContext: this.getModelContextFn,
      getSettings: () => record.settings,
      onDidChangeSettings: (listener) => {
        settingsListeners.add(listener);
        return {
          dispose() {
            settingsListeners.delete(listener);
          },
        };
      },
      onDidMountEditor: (cb) => {
        const owned = new Map<Monaco.editor.IStandaloneCodeEditor, Monaco.IDisposable>();
        const wrapped: EditorMountCallback = (editor) => {
          const d = cb(editor);
          owned.set(editor, d);
          return d;
        };
        mountCallbacks.add(wrapped);
        for (const editor of this.mountedEditors) {
          this.attachEditorCallback(record, editor, wrapped);
        }
        return {
          dispose() {
            mountCallbacks.delete(wrapped);
            for (const [editor, d] of owned.entries()) {
              const removed = record.editorDisposables.get(editor)?.delete(d) ?? false;
              if (!removed) continue;
              try {
                d.dispose();
              } catch {
                // Ignore per-editor cleanup errors.
              }
            }
            owned.clear();
          },
        };
      },
    };

    try {
      record.mainDisposable = extension.activate(ctx);
      this.active.set(extension.id, record);
    } catch {
      for (const editor of [...record.editorDisposables.keys()]) {
        this.disposeEditorForRecord(record, editor);
      }
      record.mountCallbacks.clear();
      record.settingsListeners.clear();
    }
  }

  private deactivate(extensionId: string): void {
    const record = this.active.get(extensionId);
    if (!record) return;
    this.active.delete(extensionId);

    for (const editor of [...record.editorDisposables.keys()]) {
      this.disposeEditorForRecord(record, editor);
    }
    record.mountCallbacks.clear();
    record.settingsListeners.clear();
    try {
      record.mainDisposable.dispose();
    } catch {
      // Ignore cleanup errors from individual extensions.
    }
  }

  private mountEditorForRecord(
    record: ActiveExtensionRecord,
    editor: Monaco.editor.IStandaloneCodeEditor,
  ): void {
    for (const cb of [...record.mountCallbacks]) {
      this.attachEditorCallback(record, editor, cb);
    }
  }

  private attachEditorCallback(
    record: ActiveExtensionRecord,
    editor: Monaco.editor.IStandaloneCodeEditor,
    cb: EditorMountCallback,
  ): void {
    try {
      const disposable = cb(editor);
      let bucket = record.editorDisposables.get(editor);
      if (!bucket) {
        bucket = new Set();
        record.editorDisposables.set(editor, bucket);
      }
      bucket.add(disposable);
    } catch {
      // Isolate per-editor extension mount failure.
    }
  }

  private disposeEditorForRecord(
    record: ActiveExtensionRecord,
    editor: Monaco.editor.IStandaloneCodeEditor,
  ): void {
    const bucket = record.editorDisposables.get(editor);
    if (!bucket) return;
    record.editorDisposables.delete(editor);
    for (const disposable of [...bucket]) {
      try {
        disposable.dispose();
      } catch {
        // Ignore cleanup errors.
      }
    }
  }
}

let sharedHost: MonacoExtensionHost | null = null;

export function getSharedMonacoExtensionHost(): MonacoExtensionHost {
  if (!sharedHost) {
    sharedHost = new MonacoExtensionHost();
  }
  return sharedHost;
}
