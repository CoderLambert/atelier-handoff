/**
 * @file 协调 Monaco 编辑器按语言两阶段懒加载服务端四源合并代码片段、SSE 热刷新与编辑器右键「将选区沉淀为代码片段」动作。
 * @implementation 仅在编辑器打开对应语言时拉取 /api/editor-extensions/snippets/resolved 并注册 Provider；收到 editor-extensions.snippets-updated 后仅重载已激活语言并释放旧 Disposable，非取消类加载失败输出告警便于排障。
 * @updated 2026-12-30T05:20:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import { escapeSelectionForSnippetBody } from '@shared/editor-extensions';
import { resolveSnippetsForLanguage } from '@/api/snippets';
import { getTranslator } from '@/i18n';
import {
  createSnippetPackExtension,
  extractImportsForSelection,
} from '@components/code/extensions/snippet-pack';
import type {
  MonacoClientExtension,
  MonacoExtensionActivationContext,
} from '@components/code/extensions/types';
import { openSnippetStudio } from './snippet-studio-store';
import { subscribeSnippetsUpdated } from './events-bus';

interface LoadedLanguageSlot {
  readonly language: string;
  readonly projectId: string | null;
  revision: string;
  disposables: Monaco.IDisposable[];
  controller: AbortController | null;
}

export interface SnippetCoordinator {
  ensureLanguageLoaded(language: string, projectId?: string | null): Promise<void>;
  refreshLoadedLanguages(projectId?: string | null): Promise<void>;
  dispose(): void;
}

function disposeAll(items: readonly Monaco.IDisposable[]): void {
  for (const item of items) {
    try {
      item.dispose();
    } catch {
      // Isolate provider disposal failures.
    }
  }
}

export function createSnippetCoordinator(
  ctx: MonacoExtensionActivationContext,
): SnippetCoordinator {
  const slots = new Map<string, LoadedLanguageSlot>();
  let disposed = false;

  async function loadSlot(slot: LoadedLanguageSlot): Promise<void> {
    if (disposed) return;
    slot.controller?.abort();
    const controller = new AbortController();
    slot.controller = controller;

    try {
      const resolved = await resolveSnippetsForLanguage(
        slot.language,
        slot.projectId,
        controller.signal,
      );
      if (disposed || controller.signal.aborted) return;
      if (slot.revision === resolved.revision && slot.disposables.length > 0) return;

      disposeAll(slot.disposables);
      const nextDisposables: Monaco.IDisposable[] = [];
      for (const pack of resolved.packs) {
        const ext = createSnippetPackExtension(`resolved:${pack.id}`, pack);
        nextDisposables.push(ext.activate(ctx));
      }
      slot.disposables = nextDisposables;
      slot.revision = resolved.revision;
    } catch (err) {
      if (!controller.signal.aborted && !disposed) {
        console.warn(`[snippet-coordinator] Failed to load snippets for "${slot.language}":`, err);
      }
      // Evict uninitialized slot on failed initial load so subsequent editor opens can retry.
      if (!slot.revision) {
        slots.delete(`${slot.projectId ?? 'global'}::${slot.language}`);
      }
    }
  }

  async function ensureLanguageLoaded(language: string, projectId?: string | null): Promise<void> {
    if (disposed || !language.trim()) return;
    const normalizedLang = language.trim().toLowerCase();
    const normalizedProject = projectId ?? null;
    const key = `${normalizedProject ?? 'global'}::${normalizedLang}`;
    const existing = slots.get(key);
    if (existing) return;

    const slot: LoadedLanguageSlot = {
      language: normalizedLang,
      projectId: normalizedProject,
      revision: '',
      disposables: [],
      controller: null,
    };
    slots.set(key, slot);
    await loadSlot(slot);
  }

  async function refreshLoadedLanguages(
    projectId?: string | null,
    languages?: readonly string[],
  ): Promise<void> {
    if (disposed) return;
    const langSet =
      languages && languages.length > 0
        ? new Set(languages.map((lang) => lang.trim().toLowerCase()).filter(Boolean))
        : null;
    const targets = [...slots.values()].filter((slot) => {
      if (projectId && slot.projectId !== null && slot.projectId !== projectId) return false;
      if (langSet && langSet.size > 0 && !langSet.has(slot.language)) return false;
      return true;
    });
    await Promise.all(targets.map((slot) => loadSlot(slot)));
  }

  const unsubscribeSse = subscribeSnippetsUpdated((event) => {
    void refreshLoadedLanguages(event.projectId ?? null, event.languages);
  });

  return {
    ensureLanguageLoaded,
    refreshLoadedLanguages,
    dispose() {
      disposed = true;
      unsubscribeSse();
      for (const slot of slots.values()) {
        slot.controller?.abort();
        disposeAll(slot.disposables);
      }
      slots.clear();
    },
  };
}

export const DYNAMIC_SNIPPETS_EXTENSION_ID = 'atelier.dynamic-snippets';

export function createDynamicSnippetsExtension(): MonacoClientExtension {
  return {
    id: DYNAMIC_SNIPPETS_EXTENSION_ID,
    activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
      const coordinator = createSnippetCoordinator(ctx);
      const disposables: Monaco.IDisposable[] = [];

      const loadForEditor = (editor: Monaco.editor.IStandaloneCodeEditor) => {
        const model = editor.getModel();
        if (!model) return;
        const lang = model.getLanguageId();
        const modelCtx = ctx.getActiveModelContext(model);
        void coordinator.ensureLanguageLoaded(lang, modelCtx?.projectId ?? null);
      };

      disposables.push(
        ctx.onDidMountEditor((editor) => {
          loadForEditor(editor);
          const subDisposables: Monaco.IDisposable[] = [];
          if (typeof editor.onDidChangeModel === 'function') {
            subDisposables.push(editor.onDidChangeModel(() => loadForEditor(editor)));
          }
          if (typeof editor.onDidChangeModelLanguage === 'function') {
            subDisposables.push(editor.onDidChangeModelLanguage(() => loadForEditor(editor)));
          }
          if (typeof editor.addAction === 'function') {
            const t = getTranslator('workbench');
            subDisposables.push(
              editor.addAction({
                id: 'atelier.snippet.createFromSelection',
                label: t('snippetStudio.createFromSelection'),
                precondition: 'editorHasSelection',
                contextMenuGroupId: '9_cutcopypaste',
                contextMenuOrder: 99,
                run(ed) {
                  const model = ed.getModel();
                  const selection = ed.getSelection();
                  if (!model || !selection || selection.isEmpty()) return;
                  const selectedText = model.getValueInRange(selection);
                  if (!selectedText.trim()) return;
                  const modelCtx = ctx.getActiveModelContext(model);
                  const lang = model.getLanguageId();
                  const sourceText = typeof model.getValue === 'function' ? model.getValue() : '';
                  const selectionImports = extractImportsForSelection(
                    sourceText,
                    selectedText,
                    lang,
                  );
                  openSnippetStudio({
                    projectId: modelCtx?.projectId ?? null,
                    initialLanguage: lang,
                    selectionBody: escapeSelectionForSnippetBody(selectedText),
                    ...(selectionImports.length > 0 ? { selectionImports } : {}),
                  });
                },
              }),
            );
          }
          return {
            dispose() {
              disposeAll(subDisposables);
            },
          };
        }),
      );

      return {
        dispose() {
          disposeAll(disposables);
          coordinator.dispose();
        },
      };
    },
  };
}
