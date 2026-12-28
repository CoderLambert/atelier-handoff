/**
 * @file Code Explorer IDE 轻量多语言代码大纲（Outline）符号提取纯函数。
 * @implementation 零外部依赖，支持 TypeScript/JavaScript/TSX/JSX、Python、Go、Rust、Markdown、CSS/SCSS 与 JSON 顶层符号提取，按行号升序输出供侧栏 Outline 列表快速跳转。
 * @updated 2026-12-21T01:40:00-08:00
 */

export type OutlineSymbolKind =
  | 'function'
  | 'class'
  | 'interface'
  | 'type'
  | 'enum'
  | 'method'
  | 'const'
  | 'heading'
  | 'property';

export interface OutlineSymbol {
  readonly name: string;
  readonly kind: OutlineSymbolKind;
  readonly line: number;
  readonly column: number;
  readonly depth: number;
}

const MAX_OUTLINE_SYMBOLS = 250;

function normalizeLang(filePath: string, language?: string): string {
  const lang = (language || '').trim().toLowerCase();
  if (lang) return lang;
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  if (ext === 'ts' || ext === 'mts' || ext === 'cts') return 'typescript';
  if (ext === 'tsx') return 'tsx';
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return 'javascript';
  if (ext === 'jsx') return 'jsx';
  if (ext === 'py') return 'python';
  if (ext === 'go') return 'go';
  if (ext === 'rs') return 'rust';
  if (ext === 'md' || ext === 'mdx') return 'markdown';
  if (ext === 'css' || ext === 'scss') return 'css';
  if (ext === 'json') return 'json';
  return 'plaintext';
}

const TS_CONTROL_KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'new',
  'super',
  'constructor',
]);

export function extractDocumentSymbols(
  content: string,
  filePath: string,
  language?: string,
): readonly OutlineSymbol[] {
  if (!content) return [];
  const lang = normalizeLang(filePath, language);
  const lines = content.split(/\r?\n/u);
  const symbols: OutlineSymbol[] = [];

  const push = (
    name: string,
    kind: OutlineSymbolKind,
    lineIndex: number,
    rawLine: string,
    depth = 0,
  ) => {
    if (!name || symbols.length >= MAX_OUTLINE_SYMBOLS) return;
    const colIdx = rawLine.indexOf(name);
    symbols.push({
      name,
      kind,
      line: lineIndex + 1,
      column: colIdx >= 0 ? colIdx + 1 : 1,
      depth,
    });
  };

  if (lang === 'markdown') {
    let inFence = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      if (/^\s*```/u.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const m = /^(#{1,4})\s+(.+?)\s*#*$/u.exec(line);
      if (m) {
        const level = (m[1]?.length ?? 1) - 1;
        push((m[2] ?? '').trim(), 'heading', i, line, level);
      }
    }
    return symbols;
  }

  if (lang === 'json') {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      const m = /^(\s{0,2})"([^"\\]{1,80})"\s*:/u.exec(line);
      if (m) {
        push(m[2] ?? '', 'property', i, line, 0);
      }
    }
    return symbols;
  }

  if (lang === 'python') {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      const cls = /^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);
      if (cls) {
        push(cls[2] ?? '', 'class', i, line, Math.min(2, Math.floor((cls[1]?.length ?? 0) / 4)));
        continue;
      }
      const fn = /^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/u.exec(line);
      if (fn) {
        const indent = fn[1]?.length ?? 0;
        push(
          fn[2] ?? '',
          indent > 0 ? 'method' : 'function',
          i,
          line,
          Math.min(2, Math.floor(indent / 4)),
        );
      }
    }
    return symbols;
  }

  if (lang === 'go') {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      const method = /^func\s+\([^)]+\)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/u.exec(line);
      if (method) {
        push(method[1] ?? '', 'method', i, line, 0);
        continue;
      }
      const fn = /^func\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[[^\]]*\])?\s*\(/u.exec(line);
      if (fn) {
        push(fn[1] ?? '', 'function', i, line, 0);
        continue;
      }
      const iface = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+interface\b/u.exec(line);
      if (iface) {
        push(iface[1] ?? '', 'interface', i, line, 0);
        continue;
      }
      const st = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+struct\b/u.exec(line);
      if (st) {
        push(st[1] ?? '', 'class', i, line, 0);
        continue;
      }
      const tp = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+/u.exec(line);
      if (tp) {
        push(tp[1] ?? '', 'type', i, line, 0);
      }
    }
    return symbols;
  }

  if (lang === 'rust') {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      const indent = line.length - line.trimStart().length;
      const depth = indent >= 2 ? 1 : 0;
      const fn = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(
        line,
      );
      if (fn) {
        push(fn[1] ?? '', depth > 0 ? 'method' : 'function', i, line, depth);
        continue;
      }
      const st = /^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);
      if (st) {
        push(st[1] ?? '', 'class', i, line, depth);
        continue;
      }
      const tr = /^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);
      if (tr) {
        push(tr[1] ?? '', 'interface', i, line, depth);
        continue;
      }
      const en = /^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);
      if (en) {
        push(en[1] ?? '', 'enum', i, line, depth);
      }
    }
    return symbols;
  }

  if (lang === 'css' || lang === 'scss') {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      const trimmed = line.trim();
      if (
        !trimmed ||
        trimmed.startsWith('/*') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('//')
      ) {
        continue;
      }
      const atRule = /^(@(?:media|keyframes|layer)\s+[^{]+)\{/u.exec(trimmed);
      if (atRule) {
        push((atRule[1] ?? '').trim().slice(0, 60), 'type', i, line, 0);
        continue;
      }
      const sel = /^([.#a-zA-Z\[][^{@:;]{1,70})\{\s*$/u.exec(line);
      if (sel) {
        push((sel[1] ?? '').trim(), 'property', i, line, 0);
      }
    }
    return symbols;
  }

  // Default: TypeScript / JavaScript / TSX / JSX
  if (lang === 'typescript' || lang === 'tsx' || lang === 'javascript' || lang === 'jsx') {
    let inBlockComment = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      const trimmed = line.trim();
      if (inBlockComment) {
        if (trimmed.includes('*/')) inBlockComment = false;
        continue;
      }
      if (trimmed.startsWith('/*')) {
        if (!trimmed.includes('*/')) inBlockComment = true;
        continue;
      }
      if (!trimmed || trimmed.startsWith('//')) continue;

      const fnDecl =
        /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(
          trimmed,
        );
      if (fnDecl) {
        push(fnDecl[1] ?? '', 'function', i, line, 0);
        continue;
      }

      const clsDecl =
        /^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(
          trimmed,
        );
      if (clsDecl) {
        push(clsDecl[1] ?? '', 'class', i, line, 0);
        continue;
      }

      const ifaceDecl = /^(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(trimmed);
      if (ifaceDecl) {
        push(ifaceDecl[1] ?? '', 'interface', i, line, 0);
        continue;
      }

      const typeDecl = /^(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*=/u.exec(
        trimmed,
      );
      if (typeDecl) {
        push(typeDecl[1] ?? '', 'type', i, line, 0);
        continue;
      }

      const enumDecl = /^(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(
        trimmed,
      );
      if (enumDecl) {
        push(enumDecl[1] ?? '', 'enum', i, line, 0);
        continue;
      }

      const arrowConst =
        /^(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=>/u.exec(
          trimmed,
        );
      if (arrowConst) {
        push(arrowConst[1] ?? '', 'function', i, line, 0);
        continue;
      }

      const exportedConst = /^export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/u.exec(trimmed);
      if (exportedConst) {
        push(exportedConst[1] ?? '', 'const', i, line, 0);
        continue;
      }

      // Indented class method (2 or 4 spaces)
      const methodDecl =
        /^(\s{2,4})(?:(?:public|private|protected|static|readonly|override|async)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::[^{=]+)?\{/u.exec(
          line,
        );
      if (methodDecl) {
        const name = methodDecl[2] ?? '';
        if (name && !TS_CONTROL_KEYWORDS.has(name)) {
          push(name, 'method', i, line, 1);
        }
      }
    }
  }

  return symbols;
}

export interface LspOutlineSymbolInput {
  readonly name: string;
  readonly kind: number;
  readonly line: number;
  readonly column: number;
  readonly depth?: number;
}

function mapLspSymbolKind(kind: number): OutlineSymbolKind {
  switch (kind) {
    case 12: // Function
      return 'function';
    case 6: // Method
    case 9: // Constructor
      return 'method';
    case 5: // Class
    case 23: // Struct
      return 'class';
    case 11: // Interface
      return 'interface';
    case 26: // TypeParameter
      return 'type';
    case 10: // Enum
      return 'enum';
    case 7: // Property
    case 8: // Field
    case 22: // EnumMember
      return 'property';
    default:
      return 'const';
  }
}

/**
 * Converts LSP documentSymbol entries into OutlinePanel items.
 */
export function mapLspDocumentSymbolsToOutline(
  symbols: readonly LspOutlineSymbolInput[],
): OutlineSymbol[] {
  const out: OutlineSymbol[] = [];
  for (const sym of symbols) {
    const name = sym.name.trim();
    if (!name) continue;
    out.push({
      name,
      kind: mapLspSymbolKind(sym.kind),
      line: Math.max(1, sym.line),
      column: Math.max(1, sym.column),
      depth: Math.max(0, Math.min(4, sym.depth ?? 0)),
    });
  }
  return out;
}

export type OutlineSortMode = 'position' | 'name';

export interface OutlineTreeNode {
  readonly id: string;
  readonly symbol: OutlineSymbol;
  readonly children: readonly OutlineTreeNode[];
}

export interface VisibleOutlineRow {
  readonly id: string;
  readonly symbol: OutlineSymbol;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly isExpanded: boolean;
  readonly isStructural: boolean;
  readonly isUnknown: boolean;
}

export interface FlattenOutlineOptions {
  readonly filter: string;
  readonly sortMode: OutlineSortMode;
  readonly structureOnly: boolean;
  readonly collapsedIds: ReadonlySet<string>;
}

const STRUCTURAL_KINDS: ReadonlySet<OutlineSymbolKind> = new Set([
  'function',
  'method',
  'class',
  'interface',
  'type',
  'enum',
  'heading',
]);

export function isStructuralSymbolKind(kind: OutlineSymbolKind): boolean {
  return STRUCTURAL_KINDS.has(kind);
}

interface MutableOutlineTreeNode {
  readonly id: string;
  readonly symbol: OutlineSymbol;
  readonly children: MutableOutlineTreeNode[];
}

/**
 * Reconstructs a nested symbol tree from flat depth-annotated OutlineSymbol entries.
 */
export function buildOutlineTree(symbols: readonly OutlineSymbol[]): readonly OutlineTreeNode[] {
  const roots: MutableOutlineTreeNode[] = [];
  const stack: Array<{ depth: number; node: MutableOutlineTreeNode }> = [];

  for (let i = 0; i < symbols.length; i += 1) {
    const sym = symbols[i]!;
    const depth = Math.max(0, sym.depth);
    while (stack.length > 0 && stack[stack.length - 1]!.depth >= depth) {
      stack.pop();
    }
    const parent = stack.length > 0 ? stack[stack.length - 1]!.node : null;
    const siblingIndex = parent ? parent.children.length : roots.length;
    const prefix = parent ? `${parent.id}/` : '';
    const node: MutableOutlineTreeNode = {
      id: `${prefix}${sym.kind}:${sym.name}:${sym.line}:${siblingIndex}`,
      symbol: sym,
      children: [],
    };
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push({ depth, node });
  }

  return roots;
}

/**
 * Collects IDs of all nodes that currently have at least one child.
 */
export function collectExpandableOutlineIds(tree: readonly OutlineTreeNode[]): readonly string[] {
  const ids: string[] = [];
  const walk = (nodes: readonly OutlineTreeNode[]) => {
    for (const node of nodes) {
      if (node.children.length > 0) {
        ids.push(node.id);
        walk(node.children);
      }
    }
  };
  walk(tree);
  return ids;
}

function sortOutlineSiblings(
  nodes: readonly OutlineTreeNode[],
  sortMode: OutlineSortMode,
): readonly OutlineTreeNode[] {
  if (sortMode === 'position' || nodes.length <= 1) return nodes;
  return [...nodes].sort((a, b) => {
    const cmp = a.symbol.name.localeCompare(b.symbol.name, undefined, { sensitivity: 'base' });
    if (cmp !== 0) return cmp;
    return a.symbol.line - b.symbol.line;
  });
}

function filterOutlineTree(
  nodes: readonly OutlineTreeNode[],
  queryLower: string,
  structureOnly: boolean,
): readonly OutlineTreeNode[] {
  const out: OutlineTreeNode[] = [];
  for (const node of nodes) {
    const filteredChildren = filterOutlineTree(node.children, queryLower, structureOnly);
    const structural = isStructuralSymbolKind(node.symbol.kind);
    if (structureOnly && !structural && filteredChildren.length === 0) {
      continue;
    }
    const selfMatches = !queryLower || node.symbol.name.toLowerCase().includes(queryLower);
    if (!selfMatches && filteredChildren.length === 0) {
      continue;
    }
    out.push({
      id: node.id,
      symbol: node.symbol,
      children: filteredChildren,
    });
  }
  return out;
}

/**
 * Produces the visible flattened rows for OutlinePanel, applying semantic filter,
 * search query (auto-expanding matched ancestors), sibling sorting, and collapse state.
 */
export function flattenVisibleOutlineRows(
  tree: readonly OutlineTreeNode[],
  options: FlattenOutlineOptions,
): readonly VisibleOutlineRow[] {
  const queryLower = options.filter.trim().toLowerCase();
  const pruned = filterOutlineTree(tree, queryLower, options.structureOnly);
  const rows: VisibleOutlineRow[] = [];

  const visit = (nodes: readonly OutlineTreeNode[], depth: number) => {
    const ordered = sortOutlineSiblings(nodes, options.sortMode);
    for (const node of ordered) {
      const hasChildren = node.children.length > 0;
      const isExpanded =
        hasChildren && (queryLower.length > 0 || !options.collapsedIds.has(node.id));
      rows.push({
        id: node.id,
        symbol: node.symbol,
        depth,
        hasChildren,
        isExpanded,
        isStructural: isStructuralSymbolKind(node.symbol.kind),
        isUnknown: /^<unknown>$/i.test(node.symbol.name.trim()),
      });
      if (isExpanded) {
        visit(node.children, depth + 1);
      }
    }
  };

  visit(pruned, 0);
  return rows;
}

export const OUTLINE_HEIGHT_STORAGE_KEY = 'ce.outline.height';
export const OUTLINE_SORT_STORAGE_KEY = 'ce.outline.sortMode';
export const OUTLINE_STRUCTURE_ONLY_STORAGE_KEY = 'ce.outline.structureOnly';
export const DEFAULT_OUTLINE_HEIGHT = 240;
export const MIN_OUTLINE_HEIGHT = 80;
export const FALLBACK_MAX_OUTLINE_HEIGHT = 520;
export const KEYBOARD_RESIZE_STEP = 24;
export const INDENT_STEP_PX = 16;
export const BASE_PADDING_PX = 8;

export function clampOutlineHeight(value: number, maxHeight: number): number {
  const safeMax = Math.max(MIN_OUTLINE_HEIGHT, Math.round(maxHeight));
  return Math.max(MIN_OUTLINE_HEIGHT, Math.min(safeMax, Math.round(value)));
}

export function readStoredOutlineHeight(): number {
  if (typeof window === 'undefined') return DEFAULT_OUTLINE_HEIGHT;
  try {
    const raw = window.localStorage.getItem(OUTLINE_HEIGHT_STORAGE_KEY);
    if (!raw) return DEFAULT_OUTLINE_HEIGHT;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_OUTLINE_HEIGHT;
    return clampOutlineHeight(parsed, FALLBACK_MAX_OUTLINE_HEIGHT);
  } catch {
    return DEFAULT_OUTLINE_HEIGHT;
  }
}

export function writeStoredOutlineHeight(height: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OUTLINE_HEIGHT_STORAGE_KEY, String(Math.round(height)));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export function readStoredSortMode(): OutlineSortMode {
  if (typeof window === 'undefined') return 'position';
  try {
    return window.localStorage.getItem(OUTLINE_SORT_STORAGE_KEY) === 'name' ? 'name' : 'position';
  } catch {
    return 'position';
  }
}

export function readStoredStructureOnly(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(OUTLINE_STRUCTURE_ONLY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
