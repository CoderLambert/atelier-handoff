/**
 * @file 提供 LSP 补全（completion / resolve）、函数签名提示（signatureHelp）与多路 Hover 的协议归一化与去重合并工具。
 * @implementation 将 vscode-languageserver-protocol 0-based 协议载荷转换为 shared/lsp 1-based 共享模型，避免 jsonrpc-client.ts 与 manager.ts 体积膨胀。
 * @updated 2026-12-21T03:15:00-08:00
 */
import {
  CompletionItemTag,
  type CompletionItem as ProtocolCompletionItem,
  type CompletionList as ProtocolCompletionList,
  type InsertReplaceEdit,
  type MarkupContent,
  type ParameterInformation as ProtocolParameterInformation,
  type Range as ProtocolRange,
  type SignatureHelp as ProtocolSignatureHelp,
  type SignatureInformation as ProtocolSignatureInformation,
  type TextEdit as ProtocolTextEdit,
} from 'vscode-languageserver-protocol';
import type {
  LspCompletionItem,
  LspCompletionList,
  LspHoverResult,
  LspParameterInfo,
  LspRange,
  LspSignatureHelp,
  LspSignatureInfo,
  LspTextEdit,
} from '#shared/lsp/index.js';

const MAX_COMPLETION_ITEMS = 200;

function isMarkupContent(value: unknown): value is MarkupContent {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    'value' in value &&
    typeof (value as { value?: unknown }).value === 'string'
  );
}

function normalizeDocumentation(raw: string | MarkupContent | undefined): string | undefined {
  if (!raw) return undefined;
  const text = typeof raw === 'string' ? raw : isMarkupContent(raw) ? raw.value : '';
  const trimmed = text.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeRange(range: ProtocolRange): LspRange {
  return {
    line: Math.max(1, range.start.line + 1),
    column: Math.max(1, range.start.character + 1),
    endLine: Math.max(1, range.end.line + 1),
    endColumn: Math.max(1, range.end.character + 1),
  };
}

function isInsertReplaceEdit(
  edit: ProtocolTextEdit | InsertReplaceEdit,
): edit is InsertReplaceEdit {
  return 'insert' in edit && 'replace' in edit;
}

function normalizeTextEdit(edit: ProtocolTextEdit | InsertReplaceEdit): LspTextEdit {
  const range = isInsertReplaceEdit(edit) ? edit.insert : edit.range;
  return {
    range: normalizeRange(range),
    newText: edit.newText,
  };
}

export function normalizeCompletionItem(
  raw: ProtocolCompletionItem,
  serverId?: string,
): LspCompletionItem {
  const documentation = normalizeDocumentation(raw.documentation);
  const deprecated =
    Boolean(raw.deprecated) || Boolean(raw.tags?.includes(CompletionItemTag.Deprecated));
  const insertTextFormat =
    raw.insertTextFormat === 1 || raw.insertTextFormat === 2 ? raw.insertTextFormat : undefined;
  const kind =
    typeof raw.kind === 'number' && raw.kind >= 1 && raw.kind <= 25 ? raw.kind : undefined;

  return {
    label: raw.label,
    ...(kind !== undefined ? { kind } : {}),
    ...(raw.detail ? { detail: raw.detail } : {}),
    ...(documentation ? { documentation } : {}),
    ...(raw.sortText ? { sortText: raw.sortText } : {}),
    ...(raw.filterText ? { filterText: raw.filterText } : {}),
    ...(raw.insertText !== undefined ? { insertText: raw.insertText } : {}),
    ...(insertTextFormat !== undefined ? { insertTextFormat } : {}),
    ...(raw.preselect ? { preselect: true } : {}),
    ...(deprecated ? { deprecated: true } : {}),
    ...(raw.textEdit ? { textEdit: normalizeTextEdit(raw.textEdit) } : {}),
    ...(raw.additionalTextEdits && raw.additionalTextEdits.length > 0
      ? { additionalTextEdits: raw.additionalTextEdits.map((edit) => normalizeTextEdit(edit)) }
      : {}),
    ...(raw.commitCharacters && raw.commitCharacters.length > 0
      ? { commitCharacters: [...raw.commitCharacters] }
      : {}),
    ...(serverId ? { serverId } : {}),
    ...(raw.data !== undefined ? { resolveData: raw.data } : {}),
  };
}

export function toProtocolCompletionItem(item: LspCompletionItem): ProtocolCompletionItem {
  return {
    label: item.label,
    ...(item.kind !== undefined ? { kind: item.kind as ProtocolCompletionItem['kind'] } : {}),
    ...(item.detail !== undefined ? { detail: item.detail } : {}),
    ...(item.sortText !== undefined ? { sortText: item.sortText } : {}),
    ...(item.filterText !== undefined ? { filterText: item.filterText } : {}),
    ...(item.insertText !== undefined ? { insertText: item.insertText } : {}),
    ...(item.insertTextFormat !== undefined ? { insertTextFormat: item.insertTextFormat } : {}),
    ...(item.resolveData !== undefined ? { data: item.resolveData } : {}),
  };
}

export function normalizeCompletionList(
  raw: ProtocolCompletionItem[] | ProtocolCompletionList | null | undefined,
  serverId?: string,
): LspCompletionList {
  if (!raw) return { isIncomplete: false, items: [] };
  const isArray = Array.isArray(raw);
  const rawItems = isArray ? raw : raw.items;
  const isIncomplete = isArray ? false : Boolean(raw.isIncomplete);
  const items = rawItems
    .slice(0, MAX_COMPLETION_ITEMS)
    .map((item) => normalizeCompletionItem(item, serverId));
  return {
    isIncomplete: isIncomplete || rawItems.length > MAX_COMPLETION_ITEMS,
    items,
  };
}

export function mergeCompletionLists(
  lists: readonly LspCompletionList[],
  forceIncomplete = false,
): LspCompletionList {
  const seen = new Set<string>();
  const merged: LspCompletionItem[] = [];
  let isIncomplete = forceIncomplete;

  for (const list of lists) {
    if (list.isIncomplete) isIncomplete = true;
    for (const item of list.items) {
      const key = `${item.label}\u0000${String(item.kind ?? 0)}\u0000${item.insertText ?? item.label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
      if (merged.length >= MAX_COMPLETION_ITEMS) {
        isIncomplete = true;
        return { isIncomplete, items: merged };
      }
    }
  }

  return { isIncomplete, items: merged };
}

function normalizeParameterInfo(raw: ProtocolParameterInformation): LspParameterInfo {
  const documentation = normalizeDocumentation(raw.documentation);
  return {
    label: Array.isArray(raw.label) ? [raw.label[0], raw.label[1]] : raw.label,
    ...(documentation ? { documentation } : {}),
  };
}

function normalizeSignatureInfo(raw: ProtocolSignatureInformation): LspSignatureInfo {
  const documentation = normalizeDocumentation(raw.documentation);
  return {
    label: raw.label,
    ...(documentation ? { documentation } : {}),
    ...(raw.parameters && raw.parameters.length > 0
      ? { parameters: raw.parameters.map(normalizeParameterInfo) }
      : {}),
    ...(typeof raw.activeParameter === 'number' && raw.activeParameter >= 0
      ? { activeParameter: raw.activeParameter }
      : {}),
  };
}

export function normalizeSignatureHelp(
  raw: ProtocolSignatureHelp | null | undefined,
): LspSignatureHelp | null {
  if (!raw || !raw.signatures || raw.signatures.length === 0) return null;
  return {
    signatures: raw.signatures.map(normalizeSignatureInfo),
    ...(typeof raw.activeSignature === 'number' && raw.activeSignature >= 0
      ? { activeSignature: raw.activeSignature }
      : {}),
    ...(typeof raw.activeParameter === 'number' && raw.activeParameter >= 0
      ? { activeParameter: raw.activeParameter }
      : {}),
  };
}

export function mergeHoverResults(
  results: readonly (LspHoverResult | null | undefined)[],
): LspHoverResult | null {
  const parts: string[] = [];
  let range: LspRange | undefined;
  for (const result of results) {
    if (!result || !result.contents.trim()) continue;
    parts.push(result.contents.trim());
    if (!range && result.range) {
      range = result.range;
    }
  }
  if (parts.length === 0) return null;
  return {
    contents: parts.join('\n\n---\n\n'),
    ...(range ? { range } : {}),
  };
}
