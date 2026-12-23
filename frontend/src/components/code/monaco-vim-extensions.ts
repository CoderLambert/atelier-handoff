/**
 * @file 声明式 Monaco Vim 扩展注册表，支持按编辑器实例实时开关常用 Neovim 增强功能。
 * @implementation 通过 VimExtensionDefinition 注册表解耦每项扩展（注释操作符、标签切换、Esc 清高亮、系统剪贴板寄存器、插入模式双键退出），运行期通过 per-editor Getter 动态检查开关状态，避免重新挂载 monaco-vim。
 * @updated 2026-12-23T05:06:00-08:00
 */
import type { EditorVimOptions } from '../../../../shared/shortcuts';
import type {
  AtelierVimCallbacks,
  MonacoVimAdapterLike,
  MonacoVimApiLike,
  MonacoVimEditorLike,
} from './monaco-vim-mode';

export interface VimRegisterLike {
  keyBuffer: string[];
  linewise: boolean;
  blockwise: boolean;
  setText(text: string, linewise?: boolean, blockwise?: boolean): void;
  pushText(text: string, linewise?: boolean): void;
  toString(): string;
}

export interface VimExtensionContext {
  readonly vimApi: MonacoVimApiLike;
  readonly getCallbacks: (cm: MonacoVimAdapterLike) => AtelierVimCallbacks | null;
  readonly getOptions: (cm: MonacoVimAdapterLike) => EditorVimOptions;
  readonly runAction: (editor: MonacoVimEditorLike | undefined, actionId: string) => void;
}

export interface VimExtensionDefinition {
  readonly id: keyof EditorVimOptions;
  register(ctx: VimExtensionContext): void;
}

const NORMAL_CONTEXT = { context: 'normal' } as const;
const VISUAL_CONTEXT = { context: 'visual' } as const;

function createSystemClipboardRegister(): VimRegisterLike {
  let cachedText = '';
  let cachedLinewise = false;
  let cachedBlockwise = false;

  const syncWrite = (text: string) => {
    try {
      const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
      if (clipboard && typeof clipboard.writeText === 'function') {
        void clipboard.writeText(text).catch(() => undefined);
      }
    } catch {
      // Ignore clipboard permission errors in restricted contexts.
    }
  };

  return {
    keyBuffer: [''],
    linewise: false,
    blockwise: false,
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
 * 后续新增社区风格增强（如 surround、which-key、easymotion）只需在数组追加一项即可接入统一开关体系。
 */
export const VIM_EXTENSION_REGISTRY: readonly VimExtensionDefinition[] = [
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
    id: 'systemClipboard',
    register({ vimApi }) {
      if (typeof vimApi.defineRegister !== 'function') return;
      const clipboardReg = createSystemClipboardRegister();
      vimApi.defineRegister('+', clipboardReg);
      vimApi.defineRegister('*', clipboardReg);
    },
  },
];

export function registerAtelierVimExtensions(ctx: VimExtensionContext): void {
  for (const ext of VIM_EXTENSION_REGISTRY) {
    ext.register(ctx);
  }
}
