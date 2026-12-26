/**
 * @file 定义基础设施层 Ripgrep 全文搜索与文件索引的数据契约类型。
 * @implementation 零外部领域依赖，供 ripgrep-protocol、ripgrep-search 及上层宿主服务适配器共同复用。
 * @updated 2026-12-26T07:30:00-06:00
 */
export interface RipgrepSearchOptions {
  readonly query: string;
  readonly caseSensitive?: boolean;
  readonly regex?: boolean;
  readonly wholeWord?: boolean;
  readonly include?: string;
  readonly exclude?: string;
  readonly maxMatches?: number;
}

export interface RipgrepSearchMatch {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly matchText: string;
  readonly matchLength: number;
  readonly preview: string;
}

export interface RipgrepSearchResult {
  readonly query: string;
  readonly matches: readonly RipgrepSearchMatch[];
  readonly scannedFiles: number;
  readonly truncated: boolean;
  readonly truncatedReason: string | null;
  readonly engine: 'ripgrep';
}

export interface RipgrepListFilesResult {
  readonly files: readonly string[];
  readonly truncated: boolean;
  readonly engine: 'ripgrep' | 'git' | 'walk';
}

export interface RipgrepSearchParams extends RipgrepSearchOptions {
  readonly projectRoot: string;
  readonly rgCommand?: string;
  readonly timeoutMs?: number;
  readonly isPathAllowed?: (relativePath: string) => boolean;
}

export interface RipgrepListFilesParams {
  readonly projectRoot: string;
  readonly rgCommand?: string;
  readonly timeoutMs?: number;
  readonly maxFiles?: number;
  readonly isPathAllowed?: (relativePath: string) => boolean;
}
