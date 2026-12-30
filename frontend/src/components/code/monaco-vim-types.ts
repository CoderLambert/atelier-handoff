/**
 * @file Monaco Vim 桥接层与扩展注册表共享的纯类型契约。
 * @implementation 抽取 Vim 适配器、编辑器、寄存器与回调类型以消除 monaco-vim-mode 与 monaco-vim-extensions 间的循环依赖。
 * @updated 2026-12-30T08:12:00-08:00
 */
import type { AtelierEditorVimCommand } from '@shared/plugins';

export type MonacoVimModeName = 'normal' | 'insert' | 'visual' | 'replace';

export interface MonacoContextKeyLike<T> {
  set(value: T): void;
  reset(): void;
  get(): T | undefined;
}

export interface VimRegisterLike {
  keyBuffer: string[];
  linewise: boolean;
  blockwise: boolean;
  setText(text: string, linewise?: boolean, blockwise?: boolean): void;
  pushText(text: string, linewise?: boolean): void;
  toString(): string;
}

export interface MonacoVimActionLike {
  run(): Promise<void> | void;
}

export interface MonacoVimEditorLike {
  focus(): void;
  getAction(id: string): MonacoVimActionLike | null;
  trigger(source: string | null | undefined, handlerId: string, payload: unknown): void;
  getPosition?(): { readonly lineNumber: number; readonly column: number } | null;
  revealLineInCenter?(lineNumber: number): void;
  revealRangeAtTop?(range: {
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
  }): void;
  getTopForLineNumber?(lineNumber: number): number;
  setScrollTop?(newScrollTop: number): void;
  getLayoutInfo?(): { readonly height: number };
  getDomNode?(): HTMLElement | null;
  onDidFocusEditorText?(listener: () => void): { dispose(): void };
  createContextKey?(key: string, defaultValue: boolean): MonacoContextKeyLike<boolean>;
}

export interface MonacoVimAdapterLike {
  readonly editor?: MonacoVimEditorLike;
  on?(eventName: string, handler: (event: unknown) => void): void;
  off?(eventName: string, handler: (event: unknown) => void): void;
  dispose(): void;
}

export interface MonacoVimApiLike {
  unmap(lhs: string, ctx?: string): unknown;
  map?(lhs: string, rhs: string, ctx?: string): unknown;
  defineEx(name: string, prefix: string, fn: (cm: MonacoVimAdapterLike) => void): void;
  defineAction(name: string, fn: (cm: MonacoVimAdapterLike) => void): void;
  defineRegister?(name: string, register: VimRegisterLike): void;
  getRegisterController?(): { readonly unnamedRegister?: VimRegisterLike } | undefined;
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
