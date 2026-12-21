/**
 * @file 规范化 LSP textDocument/documentSymbol 协议响应为扁平带深度信息的大纲符号列表。
 * @implementation 同时兼容树形 DocumentSymbol[]（递归展平并记录 depth，防过深循环）与扁平 SymbolInformation[]，统一输出 1-based 行列号并限制最大返回条目数。
 * @updated 2026-12-21T01:38:00-08:00
 */
import type {
  DocumentSymbol as ProtocolDocumentSymbol,
  SymbolInformation as ProtocolSymbolInformation,
} from 'vscode-languageserver-protocol';
import type { LspDocumentSymbol } from '#shared/lsp/index.js';

const DEFAULT_MAX_SYMBOLS = 400;
const MAX_NESTING_DEPTH = 12;

function isDocumentSymbol(
  item: ProtocolDocumentSymbol | ProtocolSymbolInformation,
): item is ProtocolDocumentSymbol {
  return 'range' in item && 'selectionRange' in item;
}

/**
 * Normalizes a raw LSP `textDocument/documentSymbol` response (either hierarchical
 * `DocumentSymbol[]` or flat `SymbolInformation[]`) into a bounded flat list of
 * 1-based `LspDocumentSymbol` entries with nesting depth.
 */
export function normalizeDocumentSymbols(
  raw: readonly (ProtocolDocumentSymbol | ProtocolSymbolInformation)[] | null | undefined,
  maxItems = DEFAULT_MAX_SYMBOLS,
): LspDocumentSymbol[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const cap = Math.max(1, maxItems);
  const out: LspDocumentSymbol[] = [];

  const visitDocumentSymbol = (sym: ProtocolDocumentSymbol, depth: number): void => {
    if (out.length >= cap || depth > MAX_NESTING_DEPTH) return;
    const name = typeof sym.name === 'string' ? sym.name.trim() : '';
    if (!name) return;
    const sel = sym.selectionRange ?? sym.range;
    const full = sym.range ?? sel;
    out.push({
      name,
      ...(typeof sym.detail === 'string' && sym.detail.trim()
        ? { detail: sym.detail.trim() }
        : {}),
      kind: typeof sym.kind === 'number' && Number.isFinite(sym.kind) ? Math.trunc(sym.kind) : 13,
      line: Math.max(1, (sel?.start?.line ?? 0) + 1),
      column: Math.max(1, (sel?.start?.character ?? 0) + 1),
      endLine: Math.max(1, (full?.end?.line ?? sel?.end?.line ?? 0) + 1),
      endColumn: Math.max(1, (full?.end?.character ?? sel?.end?.character ?? 0) + 1),
      depth,
    });
    if (Array.isArray(sym.children) && sym.children.length > 0) {
      for (const child of sym.children) {
        if (out.length >= cap) break;
        visitDocumentSymbol(child, depth + 1);
      }
    }
  };

  for (const item of raw) {
    if (out.length >= cap) break;
    if (!item || typeof item !== 'object') continue;
    if (isDocumentSymbol(item)) {
      visitDocumentSymbol(item, 0);
    } else {
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!name) continue;
      const range = item.location?.range;
      out.push({
        name,
        ...(typeof item.containerName === 'string' && item.containerName.trim()
          ? { detail: item.containerName.trim() }
          : {}),
        kind:
          typeof item.kind === 'number' && Number.isFinite(item.kind) ? Math.trunc(item.kind) : 13,
        line: Math.max(1, (range?.start?.line ?? 0) + 1),
        column: Math.max(1, (range?.start?.character ?? 0) + 1),
        endLine: Math.max(1, (range?.end?.line ?? 0) + 1),
        endColumn: Math.max(1, (range?.end?.character ?? 0) + 1),
        depth: 0,
      });
    }
  }

  return out;
}
