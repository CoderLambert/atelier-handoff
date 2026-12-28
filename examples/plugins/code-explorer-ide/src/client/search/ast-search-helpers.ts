/**
 * @file 代码工作台 AST 结构化搜索的纯辅助函数与预设常量。
 * @implementation 零 React/DOM 依赖，提供语言推断、正则误用检测、宽泛通配符校验、规则生成器草稿转换及搜索结果映射。
 * @updated 2026-12-27T20:26:00-08:00
 */
import type {
  AstRuleLanguage,
  AstSearchLanguage,
  AstSearchResponse,
} from '@atelier/plugin-sdk';
import type { AstRuleBuilderDraft } from '../ast-rules/ast-rules-state.js';
import type { SearchMatch, SearchResult } from '../types.js';

export interface AstSearchLanguageOption {
  readonly value: AstSearchLanguage;
  readonly label: string;
  readonly extHint: string;
}

export interface AstSearchPreset {
  readonly label: string;
  readonly pattern: string;
  readonly replace: string;
}

export const AST_SEARCH_LANGUAGE_OPTIONS: readonly AstSearchLanguageOption[] = [
  { value: 'ts-tsx', label: 'TypeScript (TS + TSX)', extHint: '.ts/.tsx' },
  { value: 'js-jsx', label: 'JavaScript (JS + JSX)', extHint: '.js/.jsx' },
  { value: 'typescript', label: 'TypeScript', extHint: '.ts' },
  { value: 'tsx', label: 'TSX / React', extHint: '.tsx' },
  { value: 'javascript', label: 'JavaScript', extHint: '.js' },
  { value: 'jsx', label: 'JSX', extHint: '.jsx' },
  { value: 'python', label: 'Python', extHint: '.py' },
  { value: 'go', label: 'Go', extHint: '.go' },
  { value: 'rust', label: 'Rust', extHint: '.rs' },
  { value: 'css', label: 'CSS', extHint: '.css' },
  { value: 'html', label: 'HTML', extHint: '.html' },
];

export const AST_SEARCH_PRESETS: Readonly<Record<AstSearchLanguage, readonly AstSearchPreset[]>> = {
  'ts-tsx': [
    { label: 'console.debug($$$)', pattern: 'console.debug($$$ARGS)', replace: 'logger.debug($$$ARGS)' },
    { label: 'JSON.parse($A)', pattern: 'JSON.parse($A)', replace: 'safeJsonParse($A)' },
    { label: 'async function $FN($$$)', pattern: 'async function $FN($$$ARGS) { $$$BODY }', replace: '' },
  ],
  'js-jsx': [
    { label: 'console.log($$$)', pattern: 'console.log($$$ARGS)', replace: 'logger.info($$$ARGS)' },
    { label: 'JSON.parse($A)', pattern: 'JSON.parse($A)', replace: 'safeJsonParse($A)' },
  ],
  typescript: [
    { label: 'console.debug($$$)', pattern: 'console.debug($$$ARGS)', replace: 'logger.debug($$$ARGS)' },
    { label: 'JSON.parse($A)', pattern: 'JSON.parse($A)', replace: 'safeJsonParse($A)' },
  ],
  tsx: [
    { label: 'useEffect($$$)', pattern: 'useEffect($$$ARGS)', replace: '' },
    { label: 'console.debug($$$)', pattern: 'console.debug($$$ARGS)', replace: 'logger.debug($$$ARGS)' },
  ],
  javascript: [
    { label: 'console.log($$$)', pattern: 'console.log($$$ARGS)', replace: 'logger.info($$$ARGS)' },
  ],
  jsx: [
    { label: 'useEffect($$$)', pattern: 'useEffect($$$ARGS)', replace: '' },
  ],
  python: [
    { label: 'print($$$)', pattern: 'print($$$ARGS)', replace: 'logging.info($$$ARGS)' },
    { label: 'def $FN($$$):', pattern: 'def $FN($$$ARGS): $$$BODY', replace: '' },
  ],
  go: [
    { label: 'fmt.Println($$$)', pattern: 'fmt.Println($$$ARGS)', replace: 'slog.Info($$$ARGS)' },
  ],
  rust: [
    { label: '$X.unwrap()', pattern: '$X.unwrap()', replace: '$X?' },
  ],
  css: [
    { label: '!important', pattern: '$PROP: $VAL !important;', replace: '$PROP: $VAL;' },
  ],
  html: [
    { label: '<img $$$>', pattern: '<img $$$ATTRS>', replace: '' },
  ],
};

const BARE_METAVAR_RE = /^\s*(?:\$\$\$[A-Z0-9_]*|\$[A-Z0-9_]+|_[A-Z0-9_]*)\s*$/u;
const REGEX_MISUSE_RE = /(?:\\d\+|\\w\+|\\s\+|\\\(|\\\)|\\\.|\.\*|\^\w|\[\^)/u;

export function inferAstSearchLanguageFromPath(filePath: string | null | undefined): AstSearchLanguage {
  if (!filePath) return 'ts-tsx';
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.mts') || lower.endsWith('.cts') || lower.endsWith('.tsx')) {
    return 'ts-tsx';
  }
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs') || lower.endsWith('.jsx')) {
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
    .slice(0, 28);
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
    truncatedReason:
      response.truncatedReason === 'maxMatches' || response.truncatedReason === 'maxFiles'
        ? response.truncatedReason
        : null,
    binaryUnavailable: response.binaryUnavailable,
  };
}
