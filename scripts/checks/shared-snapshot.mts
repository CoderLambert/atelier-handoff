/**
 * @file 提供静态检查器共享的源码发现、文件内容缓存与懒加载只读 Babel AST 解析池。
 * @implementation 按受管目录缓存递归遍历结果，以有界并发批量读盘，并统一按文件路径与 JSX 标志缓存只读 AST；单文件语法错误统一包装为带相对路径的 SourceParseError，避免中断其余文件或吞掉其他检查项。
 * @updated 2026-12-28T03:22:00+08:00
 */
import { readdir, readFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { parse } from '@babel/parser';
import type * as t from '@babel/types';

const READ_CONCURRENCY = 32;

export interface DiscoveredFile {
  readonly absPath: string;
  readonly relPath: string;
  readonly name: string;
}

export interface CachedSourceFile extends DiscoveredFile {
  readonly content: string;
}

export class SourceParseError extends Error {
  readonly relPath: string;

  constructor(relPath: string, cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(`${relPath}: syntax error while parsing AST — ${detail}`, { cause });
    this.name = 'SourceParseError';
    this.relPath = relPath;
  }
}

export interface SourceSnapshot {
  readonly root: string;
  walkDir(relDir: string): Promise<readonly DiscoveredFile[]>;
  listFiles(
    relDirs: readonly string[],
    filter: (relPath: string, name: string) => boolean,
  ): Promise<CachedSourceFile[]>;
  readText(absPath: string): Promise<string>;
  parseAst(relPath: string, source: string, options?: { jsx?: boolean }): t.File;
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) return;
        const item = items[index];
        if (item !== undefined) {
          results[index] = await mapper(item);
        }
      }
    }),
  );
  return results;
}

export function createSourceSnapshot(root: string): SourceSnapshot {
  const dirCache = new Map<string, Promise<readonly DiscoveredFile[]>>();
  const textCache = new Map<string, Promise<string>>();
  const astCache = new Map<string, t.File | SourceParseError>();

  const walkDir = (relDir: string): Promise<readonly DiscoveredFile[]> => {
    const normalizedDir = relDir.replaceAll('\\', '/').replace(/\/+$/, '');
    const cached = dirCache.get(normalizedDir);
    if (cached) return cached;

    const promise = (async (): Promise<readonly DiscoveredFile[]> => {
      const base = resolve(root, normalizedDir);
      const entries = await readdir(base, { withFileTypes: true, recursive: true });
      const files: DiscoveredFile[] = [];
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const absPath = resolve(entry.parentPath, entry.name);
        const relPath = relative(root, absPath).replaceAll('\\', '/');
        files.push({ absPath, relPath, name: entry.name });
      }
      files.sort((a, b) => a.relPath.localeCompare(b.relPath));
      return files;
    })();

    dirCache.set(normalizedDir, promise);
    return promise;
  };

  const readText = (absPath: string): Promise<string> => {
    const cached = textCache.get(absPath);
    if (cached) return cached;
    const promise = readFile(absPath, 'utf8');
    textCache.set(absPath, promise);
    return promise;
  };

  const listFiles = async (
    relDirs: readonly string[],
    filter: (relPath: string, name: string) => boolean,
  ): Promise<CachedSourceFile[]> => {
    const dirLists = await Promise.all(relDirs.map((dir) => walkDir(dir)));
    const matched: DiscoveredFile[] = [];
    for (const list of dirLists) {
      for (const entry of list) {
        if (filter(entry.relPath, entry.name)) {
          matched.push(entry);
        }
      }
    }
    matched.sort((a, b) => a.relPath.localeCompare(b.relPath));
    return mapWithConcurrency(matched, READ_CONCURRENCY, async (entry) => ({
      ...entry,
      content: await readText(entry.absPath),
    }));
  };

  const parseAst = (relPath: string, source: string, options?: { jsx?: boolean }): t.File => {
    const jsx = options?.jsx ?? (relPath.endsWith('.tsx') || relPath.endsWith('.jsx'));
    const cacheKey = `${relPath}::${jsx ? 'jsx' : 'ts'}`;
    const cached = astCache.get(cacheKey);
    if (cached) {
      if (cached instanceof SourceParseError) throw cached;
      return cached;
    }
    try {
      const tree = parse(source, {
        sourceFilename: relPath,
        sourceType: 'unambiguous',
        createImportExpressions: true,
        plugins: jsx ? ['typescript', 'jsx'] : ['typescript'],
      });
      astCache.set(cacheKey, tree);
      return tree;
    } catch (error) {
      const wrapped = new SourceParseError(relPath, error);
      astCache.set(cacheKey, wrapped);
      throw wrapped;
    }
  };

  return { root, walkDir, listFiles, readText, parseAst };
}
