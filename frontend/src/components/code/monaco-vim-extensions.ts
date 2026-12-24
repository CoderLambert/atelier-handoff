/**
 * @file 声明式 Monaco Vim 扩展注册表，支持按编辑器实例实时开关常用 Neovim 增强功能。
 * @implementation 从左侧扩展面板 EditorExtensionsSnapshot 推导 ResolvedVimExtensionOptions；通过 VIM_EXTENSION_REGISTRY 解耦每项扩展（相对行号、代码折叠、注释、系统剪贴板、标签切换、Esc 清高亮、搜索/翻页居中、Visual 移动/连续缩进、诊断跳转、双键退出），运行期通过 per-editor Getter 动态检查开关状态，避免重新挂载 monaco-vim。
 * @updated 2026-12-23T06:00:00-08:00
 */
import type { EditorExtensionsSnapshot } from '../../../../shared/editor-extensions/types';
import type {
  AtelierVimCallbacks,
  MonacoVimAdapterLike,
  MonacoVimApiLike,
  MonacoVimEditorLike,
} from './monaco-vim-mode';

export interface ResolvedVimExtensionOptions {
  readonly relativeLineNumbers: boolean;
  readonly folding: boolean;
  readonly commentOperator: boolean;
  readonly systemClipboard: boolean;
  readonly unnamedplus: boolean;
  readonly tabNavigation: boolean;
  readonly escapeClearsSearch: boolean;
  readonly insertEscapeSequence: 'off' | 'jk' | 'jj';
  readonly centerOnSearch: boolean;
  readonly moveAndIndent: boolean;
  readonly diagnosticNav: boolean;
  readonly cheatsheet: boolean;
}

export const defaultResolvedVimExtensionOptions: ResolvedVimExtensionOptions = {
  relativeLineNumbers: true,
  folding: true,
  commentOperator: true,
  systemClipboard: true,
  unnamedplus: false,
  tabNavigation: true,
  escapeClearsSearch: true,
  insertEscapeSequence: 'off',
  centerOnSearch: false,
  moveAndIndent: true,
  diagnosticNav: true,
  cheatsheet: true,
};

export function resolveVimExtensionOptionsFromSnapshot(
  snapshot: EditorExtensionsSnapshot | null | undefined,
): ResolvedVimExtensionOptions {
  if (!snapshot?.items?.length) {
    return defaultResolvedVimExtensionOptions;
  }
  const byId = new Map(snapshot.items.map((item) => [item.manifest.id, item]));
  const isEnabled = (id: string, fallback: boolean): boolean => {
    const item = byId.get(id);
    return item ? item.effectiveEnabled : fallback;
  };
  const getSetting = (id: string, key: string): unknown => byId.get(id)?.effectiveSettings?.[key];

  const insertEscapeEnabled = isEnabled('builtin.vim-insert-escape', false);
  const rawSequence = getSetting('builtin.vim-insert-escape', 'sequence');
  const insertEscapeSequence: 'off' | 'jk' | 'jj' = !insertEscapeEnabled
    ? 'off'
    : rawSequence === 'jj'
      ? 'jj'
      : 'jk';

  const systemClipboard = isEnabled('builtin.vim-clipboard', true);
  const unnamedplus = systemClipboard && Boolean(getSetting('builtin.vim-clipboard', 'unnamedplus'));

  return {
    relativeLineNumbers: isEnabled('builtin.vim-relative-numbers', true),
    folding: isEnabled('builtin.vim-folding', true),
    commentOperator: isEnabled('builtin.vim-comment', true),
    systemClipboard,
    unnamedplus,
    tabNavigation: isEnabled('builtin.vim-tab-navigation', true),
    escapeClearsSearch: isEnabled('builtin.vim-escape-clear-search', true),
    insertEscapeSequence,
    centerOnSearch: isEnabled('builtin.vim-center-on-search', false),
    moveAndIndent: isEnabled('builtin.vim-move-and-indent', true),
    diagnosticNav: isEnabled('builtin.vim-diagnostic-nav', true),
    cheatsheet: isEnabled('builtin.vim-cheatsheet', true),
  };
}

export interface VimRegisterLike {
  keyBuffer: string[];
  linewise: boolean;
  blockwise: boolean;
  setText(text: string, linewise?: boolean, blockwise?: boolean): void;
  pushText(text: string, linewise?: boolean): void;
  toString(): string;
}

export interface ClipboardAdapterLike {
  writeText?(text: string): Promise<void> | void;
  readText?(): Promise<string>;
}

export interface VimClipboardBridge {
  syncFromOs(options: { readonly systemClipboard: boolean; readonly unnamedplus: boolean }): Promise<boolean>;
}

export interface VimExtensionContext {
  readonly vimApi: MonacoVimApiLike;
  readonly getCallbacks: (cm: MonacoVimAdapterLike) => AtelierVimCallbacks | null;
  readonly getOptions: (cm: MonacoVimAdapterLike) => ResolvedVimExtensionOptions;
  readonly getActiveOptions: () => ResolvedVimExtensionOptions;
  readonly runAction: (editor: MonacoVimEditorLike | undefined, actionId: string) => void;
  readonly centerCursor: (editor: MonacoVimEditorLike | undefined) => void;
  readonly getClipboard?: () => ClipboardAdapterLike | undefined;
}

export interface VimExtensionDefinition {
  readonly id: keyof ResolvedVimExtensionOptions;
  register(ctx: VimExtensionContext): void;
}

const NORMAL_CONTEXT = { context: 'normal' } as const;
const VISUAL_CONTEXT = { context: 'visual' } as const;

const clipboardBridgeByApi = new WeakMap<MonacoVimApiLike, VimClipboardBridge>();

export function getVimClipboardBridge(vimApi: MonacoVimApiLike): VimClipboardBridge | undefined {
  return clipboardBridgeByApi.get(vimApi);
}

function defaultGetClipboard(): ClipboardAdapterLike | undefined {
  return typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
}

function createSystemClipboardRegister(
  shouldSyncWrite: () => boolean,
  getClipboard: () => ClipboardAdapterLike | undefined,
): VimRegisterLike & { hydrate(text: string): void } {
  let cachedText = '';
  let cachedLinewise = false;
  let cachedBlockwise = false;

  const syncWrite = (text: string) => {
    if (!shouldSyncWrite()) return;
    try {
      const clipboard = getClipboard();
      if (clipboard && typeof clipboard.writeText === 'function') {
        void Promise.resolve(clipboard.writeText(text)).catch(() => undefined);
      }
    } catch {
      // Ignore clipboard permission errors in restricted contexts.
    }
  };

  return {
    keyBuffer: [''],
    linewise: false,
    blockwise: false,
    hydrate(text: string) {
      cachedText = text;
      cachedLinewise = text.endsWith('\n');
      cachedBlockwise = false;
      this.linewise = cachedLinewise;
      this.blockwise = false;
      this.keyBuffer = [cachedText];
    },
    setText(text: string, linewise = false, blockwise = false) {
      cachedText = text;
      cachedLinewise = Boolean(linewise);
      cachedBlockwise = Boolean(blockwise);
      this.linewise = cachedLinewise;
      this.blockwise = cachedBlockwise;
      this.keyBuffer = [cachedText];
      syncWrite(text);
    },
    pushText(text: string, linewise = false) {
      if (linewise && !cachedLinewise && cachedText && !cachedText.endsWith('\n')) {
        cachedText += '\n';
      }
      cachedText += text;
      cachedLinewise = cachedLinewise || Boolean(linewise);
      this.linewise = cachedLinewise;
      this.keyBuffer = [cachedText];
      syncWrite(cachedText);
    },
    toString() {
      return cachedText;
    },
  };
}

/**
 * 声明式 Vim 扩展注册表。
 * 后续新增扩展只需在 shared/editor-extensions/catalog-vim.ts 与本数组各追加一项即可接入左侧「Vim」分类开关。
 */
export const VIM_EXTENSION_REGISTRY: readonly VimExtensionDefinition[] = [
  {
    id: 'folding',
    register({ vimApi, getOptions, runAction }) {
      const foldCommands: ReadonlyArray<[string, string, string]> = [
        ['za', 'atelierVimToggleFold', 'editor.toggleFold'],
        ['zc', 'atelierVimFold', 'editor.fold'],
        ['zo', 'atelierVimUnfold', 'editor.unfold'],
        ['zC', 'atelierVimFoldRecursively', 'editor.foldRecursively'],
        ['zO', 'atelierVimUnfoldRecursively', 'editor.unfoldRecursively'],
        ['zM', 'atelierVimFoldAll', 'editor.foldAll'],
        ['zR', 'atelierVimUnfoldAll', 'editor.unfoldAll'],
      ];
      for (const [keys, actionName, monacoActionId] of foldCommands) {
        vimApi.defineAction(actionName, (cm) => {
          if (!getOptions(cm).folding) return;
          runAction(cm.editor, monacoActionId);
        });
        vimApi.mapCommand(keys, 'action', actionName, {}, NORMAL_CONTEXT);
      }
    },
  },
  {
    id: 'commentOperator',
    register({ vimApi, getOptions, runAction }) {
      vimApi.defineAction('atelierVimToggleComment', (cm) => {
        if (!getOptions(cm).commentOperator) return;
        runAction(cm.editor, 'editor.action.commentLine');
      });
      vimApi.mapCommand('gcc', 'action', 'atelierVimToggleComment', {}, NORMAL_CONTEXT);
      vimApi.mapCommand('gc', 'action', 'atelierVimToggleComment', {}, VISUAL_CONTEXT);
    },
  },
  {
    id: 'tabNavigation',
    register({ vimApi, getCallbacks, getOptions }) {
      vimApi.defineAction('atelierVimNextTab', (cm) => {
        if (!getOptions(cm).tabNavigation) return;
        getCallbacks(cm)?.onVimCommand?.('next-tab');
      });
      vimApi.defineAction('atelierVimPrevTab', (cm) => {
        if (!getOptions(cm).tabNavigation) return;
        getCallbacks(cm)?.onVimCommand?.('prev-tab');
      });
      vimApi.mapCommand('gt', 'action', 'atelierVimNextTab', {}, NORMAL_CONTEXT);
      vimApi.mapCommand('gT', 'action', 'atelierVimPrevTab', {}, NORMAL_CONTEXT);
    },
  },
  {
    id: 'escapeClearsSearch',
    register({ vimApi, getOptions }) {
      vimApi.defineAction('atelierVimEscapeClearSearch', (cm) => {
        if (!getOptions(cm).escapeClearsSearch) return;
        vimApi.handleEx?.(cm, 'nohlsearch');
      });
      vimApi.mapCommand('<Esc>', 'action', 'atelierVimEscapeClearSearch', {}, NORMAL_CONTEXT);
    },
  },
  {
    id: 'centerOnSearch',
    register({ vimApi, getOptions, runAction, centerCursor }) {
      vimApi.defineAction('atelierVimFindNextCenter', (cm) => {
        runAction(cm.editor, 'editor.action.nextMatchFindAction');
        if (getOptions(cm).centerOnSearch) {
          centerCursor(cm.editor);
        }
      });
      vimApi.defineAction('atelierVimFindPrevCenter', (cm) => {
        runAction(cm.editor, 'editor.action.previousMatchFindAction');
        if (getOptions(cm).centerOnSearch) {
          centerCursor(cm.editor);
        }
      });
      vimApi.mapCommand('n', 'action', 'atelierVimFindNextCenter', {}, NORMAL_CONTEXT);
      vimApi.mapCommand('N', 'action', 'atelierVimFindPrevCenter', {}, NORMAL_CONTEXT);
    },
  },
  {
    id: 'moveAndIndent',
    register({ vimApi, getOptions, runAction }) {
      vimApi.defineAction('atelierVimMoveLineDown', (cm) => {
        if (!getOptions(cm).moveAndIndent) return;
        runAction(cm.editor, 'editor.action.moveLinesDownAction');
      });
      vimApi.defineAction('atelierVimMoveLineUp', (cm) => {
        if (!getOptions(cm).moveAndIndent) return;
        runAction(cm.editor, 'editor.action.moveLinesUpAction');
      });
      vimApi.defineAction('atelierVimIndentVisual', (cm) => {
        if (!getOptions(cm).moveAndIndent) return;
        runAction(cm.editor, 'editor.action.indentLines');
      });
      vimApi.defineAction('atelierVimOutdentVisual', (cm) => {
        if (!getOptions(cm).moveAndIndent) return;
        runAction(cm.editor, 'editor.action.outdentLines');
      });
      vimApi.mapCommand('J', 'action', 'atelierVimMoveLineDown', {}, VISUAL_CONTEXT);
      vimApi.mapCommand('K', 'action', 'atelierVimMoveLineUp', {}, VISUAL_CONTEXT);
      vimApi.mapCommand('>', 'action', 'atelierVimIndentVisual', {}, VISUAL_CONTEXT);
      vimApi.mapCommand('<', 'action', 'atelierVimOutdentVisual', {}, VISUAL_CONTEXT);
    },
  },
  {
    id: 'cheatsheet',
    register({ vimApi, getCallbacks, getOptions }) {
      vimApi.defineAction('atelierVimOpenCheatsheet', (cm) => {
        if (!getOptions(cm).cheatsheet) return;
        getCallbacks(cm)?.onVimCommand?.('open-vim-cheatsheet');
      });
      vimApi.mapCommand('g?', 'action', 'atelierVimOpenCheatsheet', {}, NORMAL_CONTEXT);
      vimApi.mapCommand('<Space>?', 'action', 'atelierVimOpenCheatsheet', {}, NORMAL_CONTEXT);
    },
  },
  {
    id: 'systemClipboard',
    register({ vimApi, getActiveOptions, getClipboard = defaultGetClipboard }) {
      const clipboardReg = createSystemClipboardRegister(
        () => getActiveOptions().systemClipboard,
        getClipboard,
      );
      if (typeof vimApi.defineRegister === 'function') {
        vimApi.defineRegister('+', clipboardReg);
        vimApi.defineRegister('*', clipboardReg);
      }

      let hydratingFromOs = false;
      const unnamed = vimApi.getRegisterController?.()?.unnamedRegister;
      if (unnamed && typeof unnamed.setText === 'function' && typeof unnamed.pushText === 'function') {
        const origSetText = unnamed.setText.bind(unnamed);
        const origPushText = unnamed.pushText.bind(unnamed);
        unnamed.setText = (nextText: string, linewise?: boolean, blockwise?: boolean) => {
          origSetText(nextText, linewise, blockwise);
          if (!hydratingFromOs) {
            const opts = getActiveOptions();
            if (opts.systemClipboard && opts.unnamedplus) {
              clipboardReg.setText(nextText, linewise, blockwise);
            }
          }
        };
        unnamed.pushText = (nextText: string, linewise?: boolean) => {
          origPushText(nextText, linewise);
          if (!hydratingFromOs) {
            const opts = getActiveOptions();
            if (opts.systemClipboard && opts.unnamedplus) {
              clipboardReg.setText(unnamed.toString(), Boolean(unnamed.linewise), Boolean(unnamed.blockwise));
            }
          }
        };
      }

      clipboardBridgeByApi.set(vimApi, {
        async syncFromOs(opts) {
          if (!opts.systemClipboard) return false;
          const clipboard = getClipboard();
          if (!clipboard || typeof clipboard.readText !== 'function') return false;
          try {
            const osText = await clipboard.readText();
            if (typeof osText !== 'string' || osText.length === 0) return false;
            hydratingFromOs = true;
            try {
              clipboardReg.hydrate(osText);
              if (opts.unnamedplus && unnamed && typeof unnamed.setText === 'function') {
                unnamed.setText(osText, osText.endsWith('\n'), false);
              }
            } finally {
              hydratingFromOs = false;
            }
            return true;
          } catch {
            return false;
          }
        },
      });
    },
  },
];

export function registerAtelierVimExtensions(ctx: VimExtensionContext): void {
  for (const ext of VIM_EXTENSION_REGISTRY) {
    ext.register(ctx);
  }
}
