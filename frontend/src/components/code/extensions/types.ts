/**
 * @file 定义前端 MonacoClientExtension 统一激活上下文与热插拔生命周期契约。
 * @implementation 支持语言级 Provider 全局单例注册与编辑器实例级 onDidMountEditor 装饰/监听挂载，停用时一键 dispose 清理。
 * @updated 2026-12-21T03:40:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import type { MonacoModelLspContext } from '../monaco-lsp-bridge';

export interface MonacoExtensionActivationContext {
  readonly monaco: PrunedMonaco;
  readonly getActiveModelContext: (
    model: Monaco.editor.ITextModel,
  ) => MonacoModelLspContext | undefined;
  readonly getSettings: () => Readonly<Record<string, unknown>>;
  readonly onDidChangeSettings: (
    listener: (next: Readonly<Record<string, unknown>>) => void,
  ) => Monaco.IDisposable;
  readonly onDidMountEditor: (
    cb: (editor: Monaco.editor.IStandaloneCodeEditor) => Monaco.IDisposable,
  ) => Monaco.IDisposable;
}

export interface MonacoClientExtension {
  readonly id: string;
  activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable;
}
