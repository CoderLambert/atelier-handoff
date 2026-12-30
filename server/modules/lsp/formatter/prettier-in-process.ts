/**
 * @file 托管 Prettier 进程内 ESM API 加载与安全格式化执行模块。
 * @implementation 校验 realpath 不逃逸托管包目录并缓存 Prettier ESM API 实例，隔离语法错误。
 * @updated 2026-12-26T08:08:00-06:00
 */
import { access, readFile, realpath } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isPathInside } from '#server/infra/platform/path.js';
import type { ResolvedExtensionExecutable } from '#server/modules/editor-extensions/index.js';
import { MAX_STDOUT_BYTES } from './subprocess.js';
import { catchMissingFile } from '#shared/utils/async.js';

interface PrettierModuleLike {
  readonly format: (source: string, options?: Record<string, unknown>) => Promise<string> | string;
  readonly resolveConfig?: (
    filePath: string,
    options?: { readonly editorconfig?: boolean; readonly useCache?: boolean },
  ) => Promise<Record<string, unknown> | null>;
}

const MAX_PRETTIER_API_CACHE = 8;
const prettierApiCache = new Map<string, Promise<PrettierModuleLike | null>>();

export async function fileExists(absPath: string): Promise<boolean> {
  try {
    await access(absPath, fsConstants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolvePrettierEsmEntry(
  resolved: ResolvedExtensionExecutable,
  allowedRoot: string,
): Promise<string | null> {
  const realAllowedRoot = await realpath(allowedRoot).catch(() => resolve(allowedRoot));
  let curDir = dirname(resolved.entryPath);
  for (let depth = 0; depth < 3; depth += 1) {
    const pkgPath = join(curDir, 'package.json');
    try {
      const raw = await readFile(pkgPath, 'utf8');
      const parsed = JSON.parse(raw) as { name?: unknown };
      if (parsed.name === 'prettier') {
        const mjsCandidate = join(curDir, 'index.mjs');
        if (!(await fileExists(mjsCandidate))) return null;
        const realMjs = await realpath(mjsCandidate).catch(catchMissingFile(null));
        if (!realMjs || !isPathInside(realAllowedRoot, realMjs)) return null;
        return realMjs;
      }
    } catch {
      // Walk up to parent directory.
    }
    const parent = dirname(curDir);
    if (parent === curDir) break;
    curDir = parent;
  }
  return null;
}

export async function loadPrettierApi(
  resolved: ResolvedExtensionExecutable,
  allowedRoot: string,
): Promise<PrettierModuleLike | null> {
  const realMjs = await resolvePrettierEsmEntry(resolved, allowedRoot);
  if (!realMjs) return null;

  const cacheKey = `${realMjs}@${resolved.version ?? ''}`;
  let cached = prettierApiCache.get(cacheKey);
  if (!cached) {
    if (prettierApiCache.size >= MAX_PRETTIER_API_CACHE) {
      const oldestKey = prettierApiCache.keys().next().value;
      if (oldestKey) prettierApiCache.delete(oldestKey);
    }
    cached = (async () => {
      try {
        const mod = (await import(pathToFileURL(realMjs).href)) as Record<string, unknown>;
        const candidate = (
          typeof mod.format === 'function'
            ? mod
            : mod.default && typeof (mod.default as Record<string, unknown>).format === 'function'
              ? (mod.default as Record<string, unknown>)
              : null
        ) as PrettierModuleLike | null;
        if (!candidate) {
          prettierApiCache.delete(cacheKey);
        }
        return candidate;
      } catch {
        prettierApiCache.delete(cacheKey);
        return null;
      }
    })();
    prettierApiCache.set(cacheKey, cached);
  }
  return cached;
}

export async function formatWithPrettierInProcess(params: {
  readonly api: PrettierModuleLike;
  readonly absPath: string;
  readonly content: string;
  readonly tabSize?: number;
  readonly insertSpaces?: boolean;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}): Promise<{ readonly ok: boolean; readonly stdout: string }> {
  if (params.signal?.aborted) {
    return { ok: false, stdout: '' };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  const timeoutPromise = new Promise<{ readonly ok: false; readonly stdout: '' }>(
    (resolveTimeout) => {
      onAbort = () => resolveTimeout({ ok: false, stdout: '' });
      params.signal?.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => resolveTimeout({ ok: false, stdout: '' }), params.timeoutMs);
    },
  );

  const formatPromise = (async (): Promise<{ readonly ok: boolean; readonly stdout: string }> => {
    try {
      const resolvedConfig =
        typeof params.api.resolveConfig === 'function'
          ? ((await params.api.resolveConfig(params.absPath, {
              editorconfig: true,
              useCache: false,
            })) ?? {})
          : {};
      if (params.signal?.aborted) {
        return { ok: false, stdout: '' };
      }
      const formatOpts: Record<string, unknown> = {
        ...resolvedConfig,
        filepath: params.absPath,
      };
      if (resolvedConfig.tabWidth === undefined && params.tabSize !== undefined) {
        formatOpts.tabWidth = params.tabSize;
      }
      if (resolvedConfig.useTabs === undefined && params.insertSpaces !== undefined) {
        formatOpts.useTabs = !params.insertSpaces;
      }
      const formatted = await params.api.format(params.content, formatOpts);
      if (
        typeof formatted !== 'string' ||
        Buffer.byteLength(formatted, 'utf8') > MAX_STDOUT_BYTES
      ) {
        return { ok: false, stdout: '' };
      }
      return { ok: true, stdout: formatted };
    } catch {
      return { ok: false, stdout: '' };
    }
  })();

  try {
    return await Promise.race([formatPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) params.signal?.removeEventListener('abort', onAbort);
  }
}
