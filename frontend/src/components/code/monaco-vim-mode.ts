/**
 * @file Monaco Vim / Nvim 风格模态编辑桥接模块：懒加载 monaco-vim、幂等注册 Nvim LSP/诊断/Ex/Leader 键位并按编辑器实例隔离回调生命周期。
 * @implementation 通过 WeakMap 按编辑器实例路由回调、WeakSet 保证全局 Vim 动作与 Ex 命令幂等注册，并支持挂载期间同步取消以避免快速切换模式时的竞态泄漏。
 * @updated 2026-12-23T04:05:00-08:00
 */
import type { AtelierEditorVimCommand } from '@shared/plugins';
import { defaultEditorVimOptions, type EditorVimOptions } from '../../../../shared/shortcuts';
import { registerAtelierVimExtensions, type VimRegisterLike } from './monaco-vim-extensions';

export interface MonacoVimActionLike {
  run(): Promise<void> | void;
}

export interface MonacoVimEditorLike {
  focus(): void;
  getAction(id: string): MonacoVimActionLike | null;
  trigger(source: string | null | undefined, handlerId: string, payload: unknown): void;
}

export interface MonacoVimAdapterLike {
  readonly editor?: MonacoVimEditorLike;
  dispose(): void;
}

export interface MonacoVimApiLike {
  unmap(lhs: string, ctx?: string): unknown;
  map?(lhs: string, rhs: string, ctx?: string): unknown;
  defineEx(name: string, prefix: string, fn: (cm: MonacoVimAdapterLike) => void): void;
  defineAction(name: string, fn: (cm: MonacoVimAdapterLike) => void): void;
  defineRegister?(name: string, register: VimRegisterLike): void;
  handleEx?(cm: MonacoVimAdapterLike, input: string): void;
  mapCommand(
    keys: string,
    type: 'action',
    name: string,
    args?: Record<string, unknown>,
    extra?: Record<string, unknown>,
  ): void;
}

export interface MonacoVimModuleLike {
  readonly VimMode?: {
    readonly Vim?: MonacoVimApiLike;
  };
  initVimMode(
    editor: MonacoVimEditorLike,
    statusBarNode?: HTMLElement | null,
  ): MonacoVimAdapterLike;
}

export interface AtelierVimCallbacks {
  readonly onSave?: () => boolean | void | Promise<boolean | void>;
  readonly onFindReferences?: () => void;
  readonly onVimCommand?: (command: AtelierEditorVimCommand) => void;
}

export interface MountMonacoVimModeOptions {
  readonly editor: MonacoVimEditorLike;
  readonly statusBarNode: HTMLElement | null;
  readonly getCallbacks: () => AtelierVimCallbacks;
  readonly getVimOptions?: () => EditorVimOptions;
  readonly loadModule?: () => Promise<MonacoVimModuleLike | null>;
}

export interface AtelierVimModeHandle {
  readonly ready: Promise<boolean>;
  dispose(): void;
}

const registeredVimApis = new WeakSet<object>();
const callbacksByEditor = new WeakMap<MonacoVimEditorLike, () => AtelierVimCallbacks>();
const optionsByEditor = new WeakMap<MonacoVimEditorLike, () => EditorVimOptions>();

function isObjectOrFunction(value: unknown): value is Record<string, unknown> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null;
}

function isMonacoVimApiLike(value: unknown): value is MonacoVimApiLike {
  if (!isObjectOrFunction(value)) return false;
  return (
    typeof value.unmap === 'function' &&
    typeof value.defineEx === 'function' &&
    typeof value.defineAction === 'function' &&
    typeof value.mapCommand === 'function'
  );
}

export function extractMonacoVimModule(raw: unknown): MonacoVimModuleLike | null {
  if (!isObjectOrFunction(raw) || typeof raw.initVimMode !== 'function') return null;
  const initVimMode = raw.initVimMode as MonacoVimModuleLike['initVimMode'];
  let vimApi: MonacoVimApiLike | undefined;
  if (isObjectOrFunction(raw.VimMode) && isMonacoVimApiLike(raw.VimMode.Vim)) {
    vimApi = raw.VimMode.Vim;
  }
  return {
    VimMode: vimApi ? { Vim: vimApi } : undefined,
    initVimMode,
  };
}

async function defaultLoadMonacoVim(): Promise<MonacoVimModuleLike | null> {
  const raw: unknown = await import('monaco-vim');
  return extractMonacoVimModule(raw);
}

function runMonacoAction(editor: MonacoVimEditorLike | undefined, actionId: string): void {
  if (!editor) return;
  const action = editor.getAction(actionId);
  if (action) {
    void action.run();
    return;
  }
  editor.trigger('atelier.vim', actionId, null);
}

function getEditorCallbacks(cm: MonacoVimAdapterLike): AtelierVimCallbacks | null {
  const editor = cm.editor;
  if (!editor) return null;
  const getter = callbacksByEditor.get(editor);
  return getter ? getter() : null;
}

function getEditorVimOptions(cm: MonacoVimAdapterLike): EditorVimOptions {
  const editor = cm.editor;
  if (!editor) return defaultEditorVimOptions;
  const getter = optionsByEditor.get(editor);
  return getter ? getter() : defaultEditorVimOptions;
}

export function applyInsertEscapeSequence(
  vimApi: MonacoVimApiLike,
  sequence: EditorVimOptions['insertEscapeSequence'],
): void {
  vimApi.unmap('jk', 'insert');
  vimApi.unmap('jj', 'insert');
  if (sequence === 'jk' || sequence === 'jj') {
    vimApi.map?.(sequence, '<Esc>', 'insert');
  }
}

const NORMAL_CONTEXT = { context: 'normal' } as const;

export function registerAtelierNvimBindings(vimApi: MonacoVimApiLike): void {
  if (registeredVimApis.has(vimApi)) return;
  registeredVimApis.add(vimApi);

  // Free <Space> from default motion ('l') so <Space> serves as Neovim-style <Leader>.
  vimApi.unmap('<Space>');

  // Ex commands: :w / :wa / :q / :wq
  vimApi.defineEx('write', 'w', (cm) => {
    void getEditorCallbacks(cm)?.onSave?.();
  });
  vimApi.defineEx('wall', 'wa', (cm) => {
    getEditorCallbacks(cm)?.onVimCommand?.('save-all');
  });
  vimApi.defineEx('quit', 'q', (cm) => {
    getEditorCallbacks(cm)?.onVimCommand?.('close-tab');
  });
  vimApi.defineEx('wq', 'wq', (cm) => {
    const callbacks = getEditorCallbacks(cm);
    if (!callbacks) return;
    let result: boolean | void | Promise<boolean | void>;
    try {
      result = callbacks.onSave?.();
    } catch {
      return;
    }
    void Promise.resolve(result)
      .then((saved) => {
        if (saved !== false) {
          callbacks.onVimCommand?.('close-tab');
        }
      })
      .catch(() => undefined);
  });

  // Normal-mode LSP & diagnostics navigation
  vimApi.defineAction('atelierGoToDefinition', (cm) => {
    runMonacoAction(cm.editor, 'editor.action.revealDefinition');
  });
  vimApi.mapCommand('gd', 'action', 'atelierGoToDefinition', {}, NORMAL_CONTEXT);

  vimApi.defineAction('atelierGoToImplementation', (cm) => {
    runMonacoAction(cm.editor, 'atelier.goToImplementation');
  });
  vimApi.mapCommand('gI', 'action', 'atelierGoToImplementation', {}, NORMAL_CONTEXT);

  vimApi.defineAction('atelierGoToTypeDefinition', (cm) => {
    runMonacoAction(cm.editor, 'atelier.goToTypeDefinition');
  });
  vimApi.mapCommand('gy', 'action', 'atelierGoToTypeDefinition', {}, NORMAL_CONTEXT);

  vimApi.defineAction('atelierFindReferences', (cm) => {
    const callbacks = getEditorCallbacks(cm);
    if (callbacks?.onFindReferences) {
      callbacks.onFindReferences();
      return;
    }
    const editor = cm.editor;
    if (!editor) return;
    if (editor.getAction('atelier.findReferences')) {
      runMonacoAction(editor, 'atelier.findReferences');
      return;
    }
    runMonacoAction(editor, 'editor.action.referenceSearch.trigger');
  });
  vimApi.mapCommand('gr', 'action', 'atelierFindReferences', {}, NORMAL_CONTEXT);

  vimApi.defineAction('atelierShowHover', (cm) => {
    runMonacoAction(cm.editor, 'editor.action.showHover');
  });
  vimApi.mapCommand('K', 'action', 'atelierShowHover', {}, NORMAL_CONTEXT);

  vimApi.defineAction('atelierPrevDiagnostic', (cm) => {
    runMonacoAction(cm.editor, 'atelier.prevDiagnostic');
  });
  vimApi.mapCommand('[d', 'action', 'atelierPrevDiagnostic', {}, NORMAL_CONTEXT);

  vimApi.defineAction('atelierNextDiagnostic', (cm) => {
    runMonacoAction(cm.editor, 'atelier.nextDiagnostic');
  });
  vimApi.mapCommand(']d', 'action', 'atelierNextDiagnostic', {}, NORMAL_CONTEXT);

  // Cross-file navigation history
  vimApi.defineAction('atelierNavigateBack', (cm) => {
    getEditorCallbacks(cm)?.onVimCommand?.('nav-back');
  });
  vimApi.mapCommand('<C-o>', 'action', 'atelierNavigateBack', {}, NORMAL_CONTEXT);

  vimApi.defineAction('atelierNavigateForward', (cm) => {
    getEditorCallbacks(cm)?.onVimCommand?.('nav-forward');
  });
  vimApi.mapCommand('<C-i>', 'action', 'atelierNavigateForward', {}, NORMAL_CONTEXT);

  // <Space> leader workbench shortcuts
  vimApi.defineAction('atelierLeaderQuickOpen', (cm) => {
    getEditorCallbacks(cm)?.onVimCommand?.('quick-open');
  });
  vimApi.mapCommand('<Space>ff', 'action', 'atelierLeaderQuickOpen', {}, NORMAL_CONTEXT);

  vimApi.defineAction('atelierLeaderWorkspaceSearch', (cm) => {
    getEditorCallbacks(cm)?.onVimCommand?.('workspace-search');
  });
  vimApi.mapCommand('<Space>fg', 'action', 'atelierLeaderWorkspaceSearch', {}, NORMAL_CONTEXT);

  vimApi.defineAction('atelierLeaderFocusExplorer', (cm) => {
    getEditorCallbacks(cm)?.onVimCommand?.('focus-explorer');
  });
  vimApi.mapCommand('<Space>e', 'action', 'atelierLeaderFocusExplorer', {}, NORMAL_CONTEXT);

  registerAtelierVimExtensions({
    vimApi,
    getCallbacks: getEditorCallbacks,
    getOptions: getEditorVimOptions,
    runAction: runMonacoAction,
  });
}

export function mountMonacoVimMode(options: MountMonacoVimModeOptions): AtelierVimModeHandle {
  const {
    editor,
    statusBarNode,
    getCallbacks,
    getVimOptions,
    loadModule = defaultLoadMonacoVim,
  } = options;
  let disposed = false;
  let adapter: MonacoVimAdapterLike | null = null;

  callbacksByEditor.set(editor, getCallbacks);
  if (getVimOptions) {
    optionsByEditor.set(editor, getVimOptions);
  }

  const ready = loadModule()
    .then((mod) => {
      if (disposed || !mod) return false;
      if (mod.VimMode?.Vim) {
        registerAtelierNvimBindings(mod.VimMode.Vim);
        applyInsertEscapeSequence(
          mod.VimMode.Vim,
          (getVimOptions ? getVimOptions() : defaultEditorVimOptions).insertEscapeSequence,
        );
      }
      adapter = mod.initVimMode(editor, statusBarNode);
      return true;
    })
    .catch((err: unknown) => {
      console.warn('[atelier-vim] failed to initialize monaco-vim', err);
      return false;
    });

  return {
    ready,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (callbacksByEditor.get(editor) === getCallbacks) {
        callbacksByEditor.delete(editor);
      }
      if (getVimOptions && optionsByEditor.get(editor) === getVimOptions) {
        optionsByEditor.delete(editor);
      }
      adapter?.dispose();
      adapter = null;
    },
  };
}
