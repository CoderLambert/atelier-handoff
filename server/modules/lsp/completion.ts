/**
 * @file 提供 LSP 补全（completion / resolve）、函数签名提示（signatureHelp）与多路 Hover 的协议归一化、前缀过滤与去重合并工具。
 * @implementation 将 vscode-languageserver-protocol 0-based 协议载荷转换为 shared/lsp 1-based 共享模型，对超大候选集（如 Tailwind CSS 全量类名表）按当前输入前缀分级过滤后再截断，并在 resolve 时完整透传 documentation 色值。
 * @updated 2026-12-21T10:18:00-08:00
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

function isSubsequenceMatch(haystack: string, needle: string): boolean {
  let hi = 0;
  for (let ni = 0; ni < needle.length; ni += 1) {
    const ch = needle.charAt(ni);
    const found = haystack.indexOf(ch, hi);
    if (found < 0) return false;
    hi = found + 1;
  }
  return true;
}

/**
 * Extracts the completion prefix token immediately before 1-based `(line, column)` from document text.
 * Prefers the LSP item's own `textEdit.range.start.character` when available on the same line.
 */
export function extractCompletionPrefixFromText(
  text: string,
  line: number,
  column: number,
  rawItems?: readonly ProtocolCompletionItem[],
): string {
  const lines = text.split(/\r?\n/u);
  const lineIndex = Math.max(0, line - 1);
  const lineText = lines[lineIndex];
  if (!lineText) return '';
  const cursorChar = Math.max(0, Math.min(column - 1, lineText.length));

  const firstEdit = rawItems?.[0]?.textEdit;
  if (firstEdit) {
    const editRange = isInsertReplaceEdit(firstEdit) ? firstEdit.insert : firstEdit.range;
    if (editRange.start.line === lineIndex && editRange.start.character <= cursorChar) {
      const editPrefix = lineText.slice(Math.max(0, editRange.start.character), cursorChar);
      if (editPrefix.length > 0) return editPrefix;
    }
  }

  let start = cursorChar;
  while (start > 0) {
    const ch = lineText.charAt(start - 1);
    if (/[\s"'`(){}<>,;=]/u.test(ch)) break;
    start -= 1;
  }
  return lineText.slice(start, cursorChar);
}

/**
 * Filters and ranks large LSP completion lists (e.g. Tailwind CSS's 25k+ unfiltered class list)
 * against the typed prefix before capping to `limit`, preserving LSP sort order within each tier.
 */
export function selectTopCompletionItems(
  rawItems: readonly ProtocolCompletionItem[],
  filterPrefix?: string,
  limit = MAX_COMPLETION_ITEMS,
): readonly ProtocolCompletionItem[] {
  if (rawItems.length <= limit) return rawItems;
  const trimmed = (filterPrefix ?? '').trim().toLowerCase();
  if (!trimmed) {
    const utilityQuota = Math.floor(limit * 0.8);
    const positiveUtilities: ProtocolCompletionItem[] = [];
    const negativeUtilities: ProtocolCompletionItem[] = [];
    const variants: ProtocolCompletionItem[] = [];
    for (const item of rawItems) {
      if (item.label.endsWith(':')) {
        if (variants.length < limit) variants.push(item);
      } else if (item.label.startsWith('-')) {
        if (negativeUtilities.length < limit) negativeUtilities.push(item);
      } else if (positiveUtilities.length < limit) {
        positiveUtilities.push(item);
      }
      if (positiveUtilities.length >= limit && variants.length >= limit - utilityQuota) {
        break;
      }
    }
    const utilities = [...positiveUtilities, ...negativeUtilities];
    if (utilities.length === 0 || variants.length === 0) {
      return rawItems.slice(0, limit);
    }
    const chosen = utilities.slice(0, utilityQuota);
    const remainingForVariants = limit - chosen.length;
    chosen.push(...variants.slice(0, remainingForVariants));
    if (chosen.length < limit && utilities.length > utilityQuota) {
      chosen.push(...utilities.slice(utilityQuota, utilityQuota + (limit - chosen.length)));
    }
    return chosen;
  }

  const exact: ProtocolCompletionItem[] = [];
  const startsWith: ProtocolCompletionItem[] = [];
  const contains: ProtocolCompletionItem[] = [];
  const fuzzy: ProtocolCompletionItem[] = [];

  for (const item of rawItems) {
    const candidate = (item.filterText ?? item.label).toLowerCase();
    if (candidate === trimmed) {
      exact.push(item);
    } else if (candidate.startsWith(trimmed)) {
      if (exact.length + startsWith.length < limit) {
        startsWith.push(item);
      }
    } else if (candidate.includes(trimmed)) {
      if (contains.length < limit) {
        contains.push(item);
      }
    } else if (
      trimmed.length >= 2 &&
      fuzzy.length < limit &&
      isSubsequenceMatch(candidate, trimmed)
    ) {
      fuzzy.push(item);
    }
  }

  const combined: ProtocolCompletionItem[] = [];
  for (const bucket of [exact, startsWith, contains, fuzzy]) {
    for (const item of bucket) {
      combined.push(item);
      if (combined.length >= limit) return combined;
    }
  }
  return combined;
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
    ...(item.documentation !== undefined ? { documentation: item.documentation } : {}),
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
  filterPrefix?: string,
): LspCompletionList {
  if (!raw) return { isIncomplete: false, items: [] };
  const isArray = Array.isArray(raw);
  const rawItems = isArray ? raw : raw.items;
  const isIncomplete = isArray ? false : Boolean(raw.isIncomplete);
  const selected = selectTopCompletionItems(rawItems, filterPrefix, MAX_COMPLETION_ITEMS);
  const items = selected.map((item) => normalizeCompletionItem(item, serverId));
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
