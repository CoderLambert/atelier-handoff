/**
 * @file 代码工作台 AST 结构化搜索的纯辅助函数与预设常量。
 * @implementation 零 React/DOM 依赖，提供语言推断、分组语言选项、浮层自动翻转定位、键盘导航、正则误用检测、规则草稿转换及搜索结果映射。
 * @updated 2026-12-27T21:05:00-08:00
 */
import type { AstRuleLanguage, AstSearchLanguage, AstSearchResponse } from '@atelier/plugin-sdk';
import type { AstRuleBuilderDraft } from '../ast-rules/ast-rules-state.js';
import type {
  ExecutedSearchParams,
  SearchEngineMode,
  SearchEngineSnapshot,
  SearchMatch,
  SearchResult,
  SwitchSearchEngineOptions,
} from '../types.js';

export type AstLanguageGroup = 'bundle' | 'single';

export interface AstSearchLanguageOption {
  readonly value: AstSearchLanguage;
  readonly label: string;
  readonly shortLabel: string;
  readonly extHint: string;
  readonly group: AstLanguageGroup;
}

export interface AstSearchPreset {
  readonly label: string;
  readonly pattern: string;
  readonly replace: string;
}

export interface PopoverTriggerRect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface PopoverPositionResult {
  readonly top?: number;
  readonly bottom?: number;
  readonly left: number;
  readonly maxHeight: number;
  readonly placement: 'bottom' | 'top';
}

export const AST_SEARCH_LANGUAGE_OPTIONS: readonly AstSearchLanguageOption[] = [
  {
    value: 'ts-tsx',
    label: 'TypeScript (TS + TSX)',
    shortLabel: 'TS+TSX',
    extHint: '.ts/.tsx',
    group: 'bundle',
  },
  {
    value: 'js-jsx',
    label: 'JavaScript (JS + JSX)',
    shortLabel: 'JS+JSX',
    extHint: '.js/.jsx',
    group: 'bundle',
  },
  { value: 'typescript', label: 'TypeScript', shortLabel: 'TS', extHint: '.ts', group: 'single' },
  { value: 'tsx', label: 'TSX / React', shortLabel: 'TSX', extHint: '.tsx', group: 'single' },
  { value: 'javascript', label: 'JavaScript', shortLabel: 'JS', extHint: '.js', group: 'single' },
  { value: 'jsx', label: 'JSX', shortLabel: 'JSX', extHint: '.jsx', group: 'single' },
  { value: 'python', label: 'Python', shortLabel: 'PY', extHint: '.py', group: 'single' },
  { value: 'go', label: 'Go', shortLabel: 'Go', extHint: '.go', group: 'single' },
  { value: 'rust', label: 'Rust', shortLabel: 'Rust', extHint: '.rs', group: 'single' },
  { value: 'css', label: 'CSS', shortLabel: 'CSS', extHint: '.css', group: 'single' },
  { value: 'html', label: 'HTML', shortLabel: 'HTML', extHint: '.html', group: 'single' },
];

export const AST_SEARCH_PRESETS: Readonly<Record<AstSearchLanguage, readonly AstSearchPreset[]>> = {
  'ts-tsx': [
    {
      label: 'console.debug($$$)',
      pattern: 'console.debug($$$ARGS)',
      replace: 'logger.debug($$$ARGS)',
    },
    { label: 'JSON.parse($A)', pattern: 'JSON.parse($A)', replace: 'safeJsonParse($A)' },
    {
      label: 'async function $FN($$$)',
      pattern: 'async function $FN($$$ARGS) { $$$BODY }',
      replace: '',
    },
  ],
  'js-jsx': [
    { label: 'console.log($$$)', pattern: 'console.log($$$ARGS)', replace: 'logger.info($$$ARGS)' },
    { label: 'JSON.parse($A)', pattern: 'JSON.parse($A)', replace: 'safeJsonParse($A)' },
  ],
  typescript: [
    {
      label: 'console.debug($$$)',
      pattern: 'console.debug($$$ARGS)',
      replace: 'logger.debug($$$ARGS)',
    },
    { label: 'JSON.parse($A)', pattern: 'JSON.parse($A)', replace: 'safeJsonParse($A)' },
  ],
  tsx: [
    { label: 'useEffect($$$)', pattern: 'useEffect($$$ARGS)', replace: '' },
    {
      label: 'console.debug($$$)',
      pattern: 'console.debug($$$ARGS)',
      replace: 'logger.debug($$$ARGS)',
    },
  ],
  javascript: [
    { label: 'console.log($$$)', pattern: 'console.log($$$ARGS)', replace: 'logger.info($$$ARGS)' },
  ],
  jsx: [{ label: 'useEffect($$$)', pattern: 'useEffect($$$ARGS)', replace: '' }],
  python: [
    { label: 'print($$$)', pattern: 'print($$$ARGS)', replace: 'logging.info($$$ARGS)' },
    { label: 'def $FN($$$):', pattern: 'def $FN($$$ARGS): $$$BODY', replace: '' },
  ],
  go: [
    { label: 'fmt.Println($$$)', pattern: 'fmt.Println($$$ARGS)', replace: 'slog.Info($$$ARGS)' },
  ],
  rust: [{ label: '$X.unwrap()', pattern: '$X.unwrap()', replace: '$X?' }],
  css: [{ label: '!important', pattern: '$PROP: $VAL !important;', replace: '$PROP: $VAL;' }],
  html: [{ label: '<img $$$>', pattern: '<img $$$ATTRS>', replace: '' }],
};

const BARE_METAVAR_RE = /^\s*(?:\$\$\$[A-Z0-9_]*|\$[A-Z0-9_]+|_[A-Z0-9_]*)\s*$/u;
const REGEX_MISUSE_RE = /(?:\\d\+|\\w\+|\\s\+|\\\(|\\\)|\\\.|\.\*|\^\w|\[\^)/u;

export function computePopoverPosition(
  trigger: PopoverTriggerRect,
  viewport: { readonly width: number; readonly height: number },
  menu: {
    readonly minWidth: number;
    readonly preferredHeight: number;
    readonly align?: 'left' | 'right';
  },
): PopoverPositionResult {
  const padding = 12;
  const gap = 4;
  const spaceBelow = Math.max(0, viewport.height - trigger.bottom - padding - gap);
  const spaceAbove = Math.max(0, trigger.top - padding - gap);
  const flipUp = spaceBelow < Math.min(menu.preferredHeight, 220) && spaceAbove > spaceBelow;

  const rawLeft = menu.align === 'right' ? trigger.right - menu.minWidth : trigger.left;
  const maxLeft = Math.max(padding, viewport.width - menu.minWidth - padding);
  const left = Math.max(padding, Math.min(rawLeft, maxLeft));

  if (flipUp) {
    return {
      bottom: Math.max(padding, viewport.height - trigger.top + gap),
      left,
      maxHeight: Math.max(120, Math.min(menu.preferredHeight, spaceAbove)),
      placement: 'top',
    };
  }
  return {
    top: Math.max(padding, trigger.bottom + gap),
    left,
    maxHeight: Math.max(120, Math.min(menu.preferredHeight, spaceBelow)),
    placement: 'bottom',
  };
}

export function getNextListboxIndex(current: number, key: string, total: number): number | null {
  if (total <= 0) return null;
  if (key === 'ArrowDown') return (current + 1 + total) % total;
  if (key === 'ArrowUp') return (current - 1 + total) % total;
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  return null;
}

export function inferAstSearchLanguageFromPath(
  filePath: string | null | undefined,
): AstSearchLanguage {
  if (!filePath) return 'ts-tsx';
  const lower = filePath.toLowerCase();
  if (
    lower.endsWith('.ts') ||
    lower.endsWith('.mts') ||
    lower.endsWith('.cts') ||
    lower.endsWith('.tsx')
  ) {
    return 'ts-tsx';
  }
  if (
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.cjs') ||
    lower.endsWith('.jsx')
  ) {
    return 'js-jsx';
  }
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  return 'ts-tsx';
}

export function detectRegexMisuseInAstPattern(pattern: string): boolean {
  const trimmed = pattern.trim();
  if (!trimmed) return false;
  return REGEX_MISUSE_RE.test(trimmed);
}

export function isOverlyBroadAstPatternClient(pattern: string): boolean {
  const stripped = pattern.trim().replace(/^[\s(;]+|[\s);]+$/gu, '');
  if (!stripped) return true;
  return BARE_METAVAR_RE.test(stripped);
}

function toRuleBuilderLanguage(
  searchLang: AstSearchLanguage,
  samplePath?: string,
): AstRuleLanguage {
  if (searchLang === 'ts-tsx') {
    return samplePath?.toLowerCase().endsWith('.tsx') ? 'tsx' : 'typescript';
  }
  if (searchLang === 'js-jsx') {
    return samplePath?.toLowerCase().endsWith('.jsx') ? 'jsx' : 'javascript';
  }
  if (
    searchLang === 'typescript' ||
    searchLang === 'tsx' ||
    searchLang === 'javascript' ||
    searchLang === 'jsx' ||
    searchLang === 'css' ||
    searchLang === 'html'
  ) {
    return searchLang;
  }
  return 'typescript';
}

export function buildAstRuleDraftFromSearch(params: {
  readonly pattern: string;
  readonly replaceQuery: string;
  readonly language: AstSearchLanguage;
  readonly deleteMatch: boolean;
  readonly firstMatch: SearchMatch | null;
}): Partial<AstRuleBuilderDraft> {
  const trimmedPattern = params.pattern.trim();
  const slug = trimmedPattern
    .toLowerCase()
    .replace(/\$\$\$?[a-z0-9_]*/gu, '')
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 28)
    .replace(/-+$/gu, '');
  const id = slug ? `no-${slug}` : 'custom-ast-rule';
  return {
    id,
    language: toRuleBuilderLanguage(params.language, params.firstMatch?.path),
    severity: 'warning',
    message: `Avoid ${trimmedPattern.slice(0, 80)}`,
    beforeCode: trimmedPattern,
    afterCode: params.deleteMatch ? '' : params.replaceQuery.trim(),
    removeMatch: params.deleteMatch,
    invalidExamplesText: params.firstMatch?.matchText ?? '',
  };
}

export function mapAstSearchResponseToSearchResult(response: AstSearchResponse): SearchResult {
  return {
    matches: response.matches.map((m) => ({
      path: m.path,
      line: m.line,
      column: m.column,
      endLine: m.endLine,
      endColumn: m.endColumn,
      matchText: m.matchText,
      preview: m.preview,
      ...(m.replacement !== undefined ? { replacement: m.replacement } : {}),
    })),
    scannedFiles: response.scannedFiles,
    truncated: response.truncated,
    truncatedReason: response.truncatedReason ?? null,
    binaryUnavailable: response.binaryUnavailable,
  };
}

interface SwitchableSearchState {
  readonly engine: SearchEngineMode;
  readonly query: string;
  readonly replaceQuery: string;
  readonly useRegex: boolean;
  readonly executedParams: ExecutedSearchParams | null;
  readonly result: SearchResult | null;
  readonly error: string;
  readonly engineSnapshots?: Readonly<Partial<Record<SearchEngineMode, SearchEngineSnapshot>>>;
}

export function switchSearchEngineState<T extends SwitchableSearchState>(
  prev: T,
  nextEngine: SearchEngineMode,
  options?: SwitchSearchEngineOptions,
): T {
  const carryQuery = options?.carryQuery;
  const enableRegex = options?.enableRegex;
  if (prev.engine === nextEngine && carryQuery === undefined && enableRegex === undefined) {
    return prev;
  }
  const savedSnapshots: Partial<Record<SearchEngineMode, SearchEngineSnapshot>> = {
    ...(prev.engineSnapshots ?? {}),
    [prev.engine]: {
      query: prev.query,
      replaceQuery: prev.replaceQuery,
      executedParams: prev.executedParams,
      result: prev.result,
      error: prev.error,
    },
  };
  const restored = savedSnapshots[nextEngine];
  if (carryQuery !== undefined) {
    return {
      ...prev,
      engine: nextEngine,
      query: carryQuery,
      replaceQuery: restored?.replaceQuery ?? '',
      useRegex: enableRegex ? true : prev.useRegex,
      executedParams: null,
      result: null,
      error: '',
      engineSnapshots: savedSnapshots,
    };
  }
  return {
    ...prev,
    engine: nextEngine,
    query: restored?.query ?? '',
    replaceQuery: restored?.replaceQuery ?? '',
    useRegex: enableRegex ? true : prev.useRegex,
    executedParams: restored?.executedParams ?? null,
    result: restored?.result ?? null,
    error: restored?.error ?? '',
    engineSnapshots: savedSnapshots,
  };
}
