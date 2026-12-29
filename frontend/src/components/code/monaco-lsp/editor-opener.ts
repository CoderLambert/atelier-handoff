/**
 * @file 注册 Monaco LSP 跨文件编辑器打开器与 Peek 视窗关闭辅助。
 * @implementation 处理 atelier:// 协议跨文件跳转定位、来源光标记录以及从 Peek 面板跳转时的自动收起。
 * @updated 2026-12-29T02:58:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import {
  hostBindingByEditor,
  hostBindingsByProject,
  modelContexts,
  resolveModelProjectAndPath,
} from './state';

function closePeekWidgetIfOpen(editor: Monaco.editor.ICodeEditor | undefined): void {
  if (!editor) return;
  try {
    const contrib: unknown =
      typeof editor.getContribution === 'function'
        ? editor.getContribution('editor.contrib.referencesController')
        : null;
    if (contrib && typeof contrib === 'object') {
      const closeWidget = Reflect.get(contrib, 'closeWidget');
      if (typeof closeWidget === 'function') {
        Reflect.apply(closeWidget, contrib, []);
      }
    }
    if (typeof editor.trigger === 'function') {
      editor.trigger('atelier.lsp', 'closeReferenceSearch', null);
    }
  } catch {
    // Ignore if Peek widget is not mounted on this editor instance.
  }
}

function isCodeEditorInstance(value: unknown): value is Monaco.editor.ICodeEditor {
  return Boolean(
    value && typeof value === 'object' && typeof Reflect.get(value, 'getModel') === 'function',
  );
}

function resolveParentEditor(
  source: Monaco.editor.ICodeEditor | null | undefined,
): Monaco.editor.ICodeEditor | undefined {
  if (!source || typeof source !== 'object') return undefined;
  const getParentEditor = Reflect.get(source, 'getParentEditor');
  if (typeof getParentEditor === 'function') {
    const parent: unknown = Reflect.apply(getParentEditor, source, []);
    if (isCodeEditorInstance(parent)) return parent;
  }
  const parentProp: unknown = Reflect.get(source, '_parentEditor');
  if (isCodeEditorInstance(parentProp)) return parentProp;
  return undefined;
}

export function registerMonacoLspEditorOpener(monaco: PrunedMonaco): void {
  monaco.editor.registerEditorOpener({
    openCodeEditor(source, resource, selectionOrPosition) {
      if (resource.scheme !== 'atelier') return false;
      const projectId = decodeURIComponent(resource.authority);
      const filePath = resource.path.replace(/^\/+/u, '');
      if (!filePath) return false;

      const sourceModel = source?.getModel();
      const directModelCtx = sourceModel ? modelContexts.get(sourceModel) : undefined;
      const directEditorBinding = source ? hostBindingByEditor.get(source) : undefined;
      const parentEditor = resolveParentEditor(source);
      const parentEditorBinding = parentEditor ? hostBindingByEditor.get(parentEditor) : undefined;
      const parentModel = parentEditor?.getModel();
      const parentModelCtx = parentModel ? modelContexts.get(parentModel) : undefined;

      const projectBindings = hostBindingsByProject.get(projectId);
      const fallbackBinding = projectBindings
        ? [...projectBindings][projectBindings.size - 1]
        : undefined;

      const resolvedBinding = directEditorBinding ?? parentEditorBinding ?? fallbackBinding;
      const handler =
        directEditorBinding?.onOpenLocation ??
        parentEditorBinding?.onOpenLocation ??
        directModelCtx?.onOpenLocation ??
        parentModelCtx?.onOpenLocation ??
        fallbackBinding?.onOpenLocation;
      if (!handler) return false;

      const hostEditor =
        directEditorBinding?.editor ??
        parentEditorBinding?.editor ??
        parentEditor ??
        directModelCtx?.editor ??
        parentModelCtx?.editor ??
        fallbackBinding?.editor;
      const isFromPeek = Boolean(
        parentEditor ||
        (source && hostEditor && source !== hostEditor) ||
        (sourceModel && !directModelCtx && resolvedBinding),
      );

      const originEditor = isFromPeek ? hostEditor : (source ?? hostEditor);
      const originModel = originEditor?.getModel();
      const originModelCtx = originModel ? modelContexts.get(originModel) : undefined;
      const originPath =
        originModelCtx?.filePath ??
        resolvedBinding?.filePath ??
        (originModel ? resolveModelProjectAndPath(originModel)?.filePath : undefined);
      const originPos = originEditor?.getPosition?.();
      const origin =
        originPath && originPos
          ? {
              path: originPath,
              line: Math.max(1, originPos.lineNumber),
              column: Math.max(1, originPos.column),
            }
          : undefined;

      const line = Math.max(
        1,
        selectionOrPosition && 'startLineNumber' in selectionOrPosition
          ? selectionOrPosition.startLineNumber
          : (selectionOrPosition?.lineNumber ?? 1),
      );
      const column = Math.max(
        1,
        selectionOrPosition && 'startColumn' in selectionOrPosition
          ? selectionOrPosition.startColumn
          : (selectionOrPosition?.column ?? 1),
      );
      const endLine = Math.max(
        line,
        selectionOrPosition && 'endLineNumber' in selectionOrPosition
          ? selectionOrPosition.endLineNumber
          : line,
      );
      const endColumn =
        selectionOrPosition && 'endColumn' in selectionOrPosition
          ? endLine === line
            ? Math.max(column, selectionOrPosition.endColumn)
            : Math.max(1, selectionOrPosition.endColumn)
          : column;

      if (isFromPeek) {
        closePeekWidgetIfOpen(hostEditor);
      }

      handler(
        { path: filePath, line, column, endLine, endColumn },
        { ...(origin ? { origin } : {}), fromPeek: isFromPeek },
      );
      return true;
    },
  });
}
