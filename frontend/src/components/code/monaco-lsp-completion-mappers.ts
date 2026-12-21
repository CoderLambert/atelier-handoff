/**
 * @file 提供后端 LSP CompletionItem 与 SignatureHelp 到 Monaco 编辑器协议结构的纯映射函数。
 * @implementation 映射 1-based LSP 补全类型/文本编辑/自动导入 additionalTextEdits 与函数签名提示到 Monaco 枚举，零副作用、便于单元测试。
 * @updated 2026-12-21T03:36:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { LspCompletionItem, LspSignatureHelp, LspTextEdit } from '@shared/lsp';

function toMonacoRange(range: LspTextEdit['range']): Monaco.IRange {
  return {
    startLineNumber: Math.max(1, range.line),
    startColumn: Math.max(1, range.column),
    endLineNumber: Math.max(range.line, range.endLine),
    endColumn: Math.max(1, range.endColumn),
  };
}

export function mapLspCompletionKindToMonaco(
  monaco: Pick<typeof Monaco, 'languages'>,
  kind?: number,
): Monaco.languages.CompletionItemKind {
  const k = monaco.languages.CompletionItemKind;
  switch (kind) {
    case 1:
      return k.Text;
    case 2:
      return k.Method;
    case 3:
      return k.Function;
    case 4:
      return k.Constructor;
    case 5:
      return k.Field;
    case 6:
      return k.Variable;
    case 7:
      return k.Class;
    case 8:
      return k.Interface;
    case 9:
      return k.Module;
    case 10:
      return k.Property;
    case 11:
      return k.Unit;
    case 12:
      return k.Value;
    case 13:
      return k.Enum;
    case 14:
      return k.Keyword;
    case 15:
      return k.Snippet;
    case 16:
      return k.Color;
    case 17:
      return k.File;
    case 18:
      return k.Reference;
    case 19:
      return k.Folder;
    case 20:
      return k.EnumMember;
    case 21:
      return k.Constant;
    case 22:
      return k.Struct;
    case 23:
      return k.Event;
    case 24:
      return k.Operator;
    case 25:
      return k.TypeParameter;
    default:
      return k.Text;
  }
}

export function mapLspTextEditsToMonaco(
  edits?: readonly LspTextEdit[],
): Monaco.languages.TextEdit[] | undefined {
  if (!edits || edits.length === 0) return undefined;
  return edits.map((edit) => ({
    range: toMonacoRange(edit.range),
    text: edit.newText,
  }));
}

export function mapLspCompletionItemToMonaco(
  monaco: Pick<typeof Monaco, 'languages'>,
  item: LspCompletionItem,
  defaultRange: Monaco.IRange,
): Monaco.languages.CompletionItem {
  const insertText = item.textEdit?.newText ?? item.insertText ?? item.label;
  const range = item.textEdit ? toMonacoRange(item.textEdit.range) : defaultRange;
  const additionalTextEdits = mapLspTextEditsToMonaco(item.additionalTextEdits);

  return {
    label: item.label,
    kind: mapLspCompletionKindToMonaco(monaco, item.kind),
    insertText,
    range,
    ...(item.insertTextFormat === 2
      ? { insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet }
      : {}),
    ...(item.detail ? { detail: item.detail } : {}),
    ...(item.documentation ? { documentation: { value: item.documentation } } : {}),
    ...(item.sortText ? { sortText: item.sortText } : {}),
    ...(item.filterText ? { filterText: item.filterText } : {}),
    ...(item.preselect ? { preselect: true } : {}),
    ...(item.deprecated ? { tags: [monaco.languages.CompletionItemTag.Deprecated] } : {}),
    ...(item.commitCharacters ? { commitCharacters: [...item.commitCharacters] } : {}),
    ...(additionalTextEdits ? { additionalTextEdits } : {}),
  };
}

export function mapLspSignatureHelpToMonaco(sig: LspSignatureHelp): Monaco.languages.SignatureHelp {
  return {
    activeSignature: sig.activeSignature ?? 0,
    activeParameter: sig.activeParameter ?? 0,
    signatures: sig.signatures.map((entry) => ({
      label: entry.label,
      ...(entry.documentation ? { documentation: { value: entry.documentation } } : {}),
      ...(entry.activeParameter !== undefined ? { activeParameter: entry.activeParameter } : {}),
      parameters: (entry.parameters ?? []).map((param) => ({
        label: Array.isArray(param.label) ? [param.label[0], param.label[1]] : param.label,
        ...(param.documentation ? { documentation: { value: param.documentation } } : {}),
      })),
    })),
  };
}
