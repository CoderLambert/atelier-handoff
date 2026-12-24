/**
 * @file Code Explorer IDE worker search-utils.mjs 类型声明。
 * @implementation 为测试与 NodeNext TypeScript 校验提供 search-utils.mjs 导出函数的精确类型签名。
 * @updated 2026-12-22T23:02:00-08:00
 */
export interface LineMatch {
  readonly column: number;
  readonly matchText: string;
  readonly matchLength: number;
}

export interface SearchRegexOptions {
  readonly query: string;
  readonly caseSensitive?: boolean;
  readonly wholeWord?: boolean;
  readonly regex?: boolean;
  readonly useRegex?: boolean;
}

export interface ReplaceInContentOptions extends SearchRegexOptions {
  readonly replacement: string;
  readonly singleMatch?: {
    readonly line: number;
    readonly column: number;
    readonly expectedText?: string;
  };
}

export interface ReplaceInContentResult {
  readonly content: string;
  readonly replacements: number;
  readonly changed: boolean;
}

export function parseGlobPatterns(raw?: string): string[];
export function compileGlobPattern(rawPattern: string): (relPath: string) => boolean;
export function createPathFilter(includeRaw?: string, excludeRaw?: string): { readonly matchesPath: (relPath: string) => boolean };
export function buildSearchRegex(options: SearchRegexOptions): RegExp;
export function findAllLineMatches(lineText: string, matcher: RegExp): LineMatch[];
export function findFirstLineMatch(lineText: string, matcher: RegExp): LineMatch | null;
export function replaceInContent(content: string, options: ReplaceInContentOptions): ReplaceInContentResult;
