/**
 * @file 提供 Code Explorer IDE Worker 端工作区路径校验、文件枚举、全文搜索与安全替换逻辑。
 * @implementation 统一封装路径越界防护、二进制文件过滤、宿主 ripgrep 优先/JS BFS 降级搜索以及保留行尾符的批量与单点替换。
 * @updated 2026-12-26T03:40:00-06:00
 */
import type { WorkerHostBridge } from '@atelier/plugin-sdk/worker';
import {
  buildSearchRegex,
  createPathFilter,
  findAllContentMatches,
  findAllLineMatches,
  isMultilineQuery,
  replaceInContent,
  type SingleMatchTarget,
} from './search-utils.js';

export interface HostDirEntry {
  name?: string;
  isDirectory?: boolean;
  kind?: string;
  [key: string]: unknown;
}

export interface HostStatResult {
  isFile?: boolean;
  isDirectory?: boolean;
  size?: number;
  mtimeMs?: number;
  [key: string]: unknown;
}

export interface SearchMatchItem {
  path: string;
  line: number;
  column: number;
  matchText: string;
  matchLength: number;
  preview: string;
}

export interface WorkspaceSearchResult {
  query: string;
  matches: SearchMatchItem[];
  scannedFiles: number;
  truncated: boolean;
  truncatedReason: string | null;
  engine?: string;
}

export const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'coverage',
  'target',
  '.venv',
  '__pycache__',
  '.idea',
]);

const BINARY_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.bmp',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.7z',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.mp3',
  '.mp4',
  '.wav',
  '.mov',
  '.sqlite',
  '.db',
  '.wasm',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
]);

export function hasBinaryExt(name: string): boolean {
  const lower = String(name || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 && BINARY_EXTS.has(lower.slice(dot));
}

export function normalizeRelativePath(raw: unknown, fieldName = 'path'): string {
  if (typeof raw !== 'string') {
    throw new Error(`Parameter "${fieldName}" must be a non-empty string.`);
  }
  const normalized = raw.trim().replace(/\\/gu, '/').replace(/^\.\//u, '');
  if (!normalized) {
    throw new Error(`Parameter "${fieldName}" cannot be empty.`);
  }
  if (
    normalized.startsWith('/') ||
    normalized.startsWith('~') ||
    /^[a-zA-Z]:/u.test(normalized) ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new Error(`Invalid relative path for "${fieldName}": ${raw}`);
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`Invalid relative path for "${fieldName}": ${raw}`);
    }
  }
  return segments.join('/');
}

export async function statIfExists(
  bridge: WorkerHostBridge,
  targetPath: string,
): Promise<HostStatResult | null> {
  try {
    return await bridge.hostCall<HostStatResult>('fs', 'stat', { path: targetPath });
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String(Reflect.get(err, 'code')) : '';
    if (code === 'FILE_UNAVAILABLE' || code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export function sortDirEntries(entries: unknown): HostDirEntry[] {
  if (!Array.isArray(entries)) return [];
  return [...(entries as HostDirEntry[])].sort((a, b) => {
    const aDir = Boolean(a?.isDirectory || a?.kind === 'directory');
    const bDir = Boolean(b?.isDirectory || b?.kind === 'directory');
    if (aDir !== bDir) return aDir ? -1 : 1;
    return String(a?.name || '').localeCompare(String(b?.name || ''));
  });
}

export async function listAllFiles(
  bridge: WorkerHostBridge,
  options: Record<string, unknown>,
): Promise<{ files: string[]; truncated: boolean; totalCount: number }> {
  const maxFiles = Math.max(1, Math.min(10000, Number(options.maxFiles) || 5000));
  try {
    const fast = await bridge.hostCall<{ files?: string[]; truncated?: boolean }>(
      'fs',
      'listAllFiles',
      { maxFiles },
    );
    if (fast && Array.isArray(fast.files)) {
      return {
        files: fast.files,
        truncated: Boolean(fast.truncated),
        totalCount: fast.files.length,
      };
    }
  } catch {
    // Older host without fs.listAllFiles -> fall back to parallelized BFS below.
  }

  const queue: string[] = [''];
  const files: string[] = [];
  let truncated = false;
  const CONCURRENCY = 8;

  while (queue.length > 0 && files.length < maxFiles) {
    const batch = queue.splice(0, CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (currentDir) => {
        try {
          const entries = await bridge.hostCall<HostDirEntry[]>('fs', 'readdir', {
            path: currentDir,
          });
          return { currentDir, entries, err: null as unknown };
        } catch (err) {
          return { currentDir, entries: null as HostDirEntry[] | null, err };
        }
      }),
    );
    for (const { currentDir, entries, err } of results) {
      if (err) {
        if (currentDir === '') throw err instanceof Error ? err : new Error(String(err));
        continue;
      }
      const sorted = sortDirEntries(entries);
      for (const entry of sorted) {
        if (files.length >= maxFiles) {
          truncated = true;
          break;
        }
        const name = String(entry?.name || '');
        if (!name) continue;
        const entryPath = currentDir ? `${currentDir}/${name}` : name;
        const isDir = Boolean(entry?.isDirectory || entry?.kind === 'directory');
        if (isDir) {
          if (!IGNORED_DIRS.has(name)) queue.push(entryPath);
          continue;
        }
        files.push(entryPath);
      }
      if (truncated) break;
    }
  }
  if (!truncated && queue.length > 0 && files.length >= maxFiles) {
    truncated = true;
  }

  return {
    files,
    truncated,
    totalCount: files.length,
  };
}

export async function searchWorkspace(
  bridge: WorkerHostBridge,
  options: Record<string, unknown>,
): Promise<WorkspaceSearchResult> {
  const rawQuery = typeof options.query === 'string' ? options.query.trim() : '';
  if (!rawQuery) {
    return { query: '', matches: [], scannedFiles: 0, truncated: false, truncatedReason: null };
  }

  const caseSensitive = Boolean(options.caseSensitive);
  const useRegex = Boolean(options.regex);
  const wholeWord = Boolean(options.wholeWord);
  const includeRaw = typeof options.include === 'string' ? options.include : '';
  const excludeRaw = typeof options.exclude === 'string' ? options.exclude : '';
  const maxMatches = Math.max(1, Math.min(200, Number(options.maxMatches) || 100));
  const maxFiles = Math.max(10, Math.min(800, Number(options.maxFiles) || 400));
  const maxFileBytes = 256 * 1024;

  const matcher = buildSearchRegex({
    query: rawQuery,
    caseSensitive,
    regex: useRegex,
    wholeWord,
  });

  try {
    const rgResult = await bridge.hostCall<WorkspaceSearchResult>('fs', 'search', {
      query: rawQuery,
      caseSensitive,
      regex: useRegex,
      wholeWord,
      include: includeRaw || undefined,
      exclude: excludeRaw || undefined,
      maxMatches,
    });
    if (rgResult && typeof rgResult === 'object' && rgResult.engine === 'ripgrep') {
      return rgResult;
    }
  } catch {
    // Host does not expose fs.search or rg unavailable -> fall back to JS walker below.
  }

  const pathFilter = createPathFilter(includeRaw, excludeRaw);
  const queue: string[] = [''];
  const matches: SearchMatchItem[] = [];
  let scannedFiles = 0;
  let truncated = false;
  let truncatedReason: string | null = null;

  while (queue.length > 0 && scannedFiles < maxFiles && matches.length < maxMatches) {
    const currentDir = queue.shift() ?? '';
    let entries: HostDirEntry[];
    try {
      entries = await bridge.hostCall<HostDirEntry[]>('fs', 'readdir', { path: currentDir });
    } catch {
      continue;
    }
    const sorted = sortDirEntries(entries);
    for (const entry of sorted) {
      if (scannedFiles >= maxFiles) {
        truncated = true;
        truncatedReason = truncatedReason || 'maxFiles';
        break;
      }
      if (matches.length >= maxMatches) {
        truncated = true;
        truncatedReason = truncatedReason || 'maxMatches';
        break;
      }
      const name = String(entry?.name || '');
      if (!name) continue;
      const entryPath = currentDir ? `${currentDir}/${name}` : name;
      const isDir = Boolean(entry?.isDirectory || entry?.kind === 'directory');
      if (isDir) {
        if (!IGNORED_DIRS.has(name)) queue.push(entryPath);
        continue;
      }
      if (hasBinaryExt(name)) continue;
      if (!pathFilter.matchesPath(entryPath)) continue;

      let stat: HostStatResult;
      try {
        stat = await bridge.hostCall<HostStatResult>('fs', 'stat', { path: entryPath });
      } catch {
        continue;
      }
      if (!stat?.isFile || Number(stat.size || 0) > maxFileBytes) continue;

      scannedFiles += 1;
      let content: string;
      try {
        content = String(await bridge.hostCall<string>('fs', 'readFile', { path: entryPath }));
      } catch {
        continue;
      }
      if (content.includes('\u0000')) continue;

      if (isMultilineQuery(rawQuery, useRegex)) {
        const hits = findAllContentMatches(content, matcher, maxMatches - matches.length);
        for (const hit of hits) {
          matches.push({
            path: entryPath,
            line: hit.line,
            column: hit.column,
            matchText: hit.matchText,
            matchLength: hit.matchLength,
            preview: hit.preview,
          });
          if (matches.length >= maxMatches) {
            truncated = true;
            truncatedReason = 'maxMatches';
            break;
          }
        }
      } else {
        const lines = content.replace(/\r\n/gu, '\n').split('\n');
        for (let i = 0; i < lines.length && matches.length < maxMatches; i += 1) {
          const lineText = lines[i] ?? '';
          const hits = findAllLineMatches(lineText, matcher);
          for (const hit of hits) {
            matches.push({
              path: entryPath,
              line: i + 1,
              column: hit.column,
              matchText: hit.matchText,
              matchLength: hit.matchLength,
              preview: lineText.trim().slice(0, 180),
            });
            if (matches.length >= maxMatches) {
              truncated = true;
              truncatedReason = 'maxMatches';
              break;
            }
          }
        }
      }
    }
  }

  if (!truncated && queue.length > 0 && scannedFiles >= maxFiles) {
    truncated = true;
    truncatedReason = 'maxFiles';
  }

  return { query: rawQuery, matches, scannedFiles, truncated, truncatedReason };
}

export async function replaceWorkspace(
  bridge: WorkerHostBridge,
  options: Record<string, unknown>,
): Promise<{
  replacedFiles: Array<{
    path: string;
    replacements: number;
    content: string;
    mtimeMs: number | undefined;
    fileSize: number;
  }>;
  totalReplacements: number;
  skippedFiles: Array<{ path: string; reason: string }>;
  truncated: boolean;
  truncatedReason: string | null;
}> {
  const rawQuery = typeof options.query === 'string' ? options.query.trim() : '';
  if (!rawQuery) {
    throw new Error('Search query cannot be empty.');
  }
  const replacement = typeof options.replacement === 'string' ? options.replacement : '';
  const caseSensitive = Boolean(options.caseSensitive);
  const useRegex = Boolean(options.regex);
  const wholeWord = Boolean(options.wholeWord);
  const maxFileBytes = 256 * 1024;
  const singleMatch: SingleMatchTarget | null =
    options.singleMatch && typeof options.singleMatch === 'object'
      ? (options.singleMatch as SingleMatchTarget)
      : null;
  if (singleMatch && (!Array.isArray(options.paths) || options.paths.length !== 1)) {
    throw new Error('singleMatch replacement requires exactly one target path in "paths".');
  }

  buildSearchRegex({ query: rawQuery, caseSensitive, regex: useRegex, wholeWord });

  const skipSet = new Set(
    Array.isArray(options.skipPaths)
      ? options.skipPaths
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .map((p) => normalizeRelativePath(p, 'skipPaths'))
      : [],
  );

  let targetPaths: string[] = [];
  let truncated = false;
  let truncatedReason: string | null = null;
  if (Array.isArray(options.paths) && options.paths.length > 0) {
    const seen = new Set<string>();
    for (const rawPath of options.paths) {
      const normalized = normalizeRelativePath(rawPath, 'paths');
      if (!seen.has(normalized)) {
        seen.add(normalized);
        targetPaths.push(normalized);
      }
    }
  } else {
    const scan = await searchWorkspace(bridge, {
      query: rawQuery,
      caseSensitive,
      regex: useRegex,
      wholeWord,
      include: options.include,
      exclude: options.exclude,
      maxMatches: 200,
      maxFiles: Number(options.maxFiles) || 400,
    });
    targetPaths = [...new Set(scan.matches.map((m) => m.path))];
    truncated = Boolean(scan.truncated);
    truncatedReason = scan.truncatedReason ?? null;
  }

  const replacedFiles: Array<{
    path: string;
    replacements: number;
    content: string;
    mtimeMs: number | undefined;
    fileSize: number;
  }> = [];
  const skippedFiles: Array<{ path: string; reason: string }> = [];
  let totalReplacements = 0;

  for (const relPath of targetPaths) {
    if (skipSet.has(relPath)) {
      skippedFiles.push({ path: relPath, reason: 'dirty-tab' });
      continue;
    }
    const baseName = relPath.split('/').pop() || relPath;
    if (hasBinaryExt(baseName)) {
      skippedFiles.push({ path: relPath, reason: 'binary' });
      continue;
    }

    let stat: HostStatResult;
    try {
      stat = await bridge.hostCall<HostStatResult>('fs', 'stat', { path: relPath });
    } catch {
      skippedFiles.push({ path: relPath, reason: 'unreadable' });
      continue;
    }
    if (!stat?.isFile) {
      skippedFiles.push({ path: relPath, reason: 'not-file' });
      continue;
    }
    if (Number(stat.size || 0) > maxFileBytes) {
      skippedFiles.push({ path: relPath, reason: 'too-large' });
      continue;
    }

    let original: string;
    try {
      original = String(await bridge.hostCall<string>('fs', 'readFile', { path: relPath }));
    } catch {
      skippedFiles.push({ path: relPath, reason: 'unreadable' });
      continue;
    }
    if (original.includes('\u0000')) {
      skippedFiles.push({ path: relPath, reason: 'binary' });
      continue;
    }

    const res = replaceInContent(original, {
      query: rawQuery,
      replacement,
      caseSensitive,
      regex: useRegex,
      wholeWord,
      singleMatch,
    });
    if (!res.changed || res.replacements === 0) {
      continue;
    }

    await bridge.hostCall('fs', 'writeFile', { path: relPath, content: res.content });
    const afterStat = await statIfExists(bridge, relPath);
    replacedFiles.push({
      path: relPath,
      replacements: res.replacements,
      content: res.content,
      mtimeMs: typeof afterStat?.mtimeMs === 'number' ? afterStat.mtimeMs : undefined,
      fileSize:
        typeof afterStat?.size === 'number'
          ? afterStat.size
          : Buffer.byteLength(res.content, 'utf8'),
    });
    totalReplacements += res.replacements;
  }

  return {
    replacedFiles,
    totalReplacements,
    skippedFiles,
    truncated,
    truncatedReason,
  };
}
