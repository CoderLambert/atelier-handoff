/**
 * @file 基于 chokidar@4 的 LSP workspace/didChangeWatchedFiles 文件监听桥接器。
 * @implementation 接收服务端通过 client/registerCapability 动态注册的 FileSystemWatcher 规则，在项目根边界内复用 chokidar 原子写入监听，按 120ms 防抖聚合文件增删改事件并回调发送 FileEvent 列表。
 * @updated 2026-12-21T10:12:00-08:00
 */
import { relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { watch as chokidarWatch, type FSWatcher } from 'chokidar';
import { FileChangeType, WatchKind, type FileEvent } from 'vscode-languageserver-protocol';
import { canonicalPath, isPathInside, pathsEqual } from '#server/infra/platform/path.js';

const DEFAULT_DEBOUNCE_MS = 120;
const IGNORED_SEGMENTS = new Set(['.git', '.hg', '.svn', 'node_modules', 'dist', 'build']);
const ALL_WATCH_KINDS = WatchKind.Create | WatchKind.Change | WatchKind.Delete;

export interface ParsedLspWatcherRule {
  readonly baseDir: string;
  readonly pattern: string;
  readonly matcher: RegExp;
  readonly kind: number;
}

export interface LspFileWatcherBridgeOptions {
  readonly defaultRoot: string;
  readonly projectRoot: string;
  readonly debounceMs?: number;
  readonly onFileEvents: (events: readonly FileEvent[]) => void;
}

export interface LspFileWatcherBridge {
  register(registrationId: string, rawWatchers: readonly unknown[]): void;
  unregister(registrationId: string): Promise<void>;
  dispose(): Promise<void>;
  getActiveRegistrationCount(): number;
}

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * Compiles an LSP glob pattern (`**`, `*`, `?`, `{a,b}`) into a RegExp matching POSIX relative paths.
 */
export function compileLspGlobPattern(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/gu, '/').replace(/^\.\//u, '');
  let regex = '^';
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized.charAt(i);
    if (ch === '*') {
      if (normalized.charAt(i + 1) === '*') {
        if (normalized.charAt(i + 2) === '/') {
          regex += '(?:.*/)?';
          i += 3;
        } else {
          regex += '.*';
          i += 2;
        }
      } else {
        regex += '[^/]*';
        i += 1;
      }
    } else if (ch === '?') {
      regex += '[^/]';
      i += 1;
    } else if (ch === '{') {
      const closeIdx = normalized.indexOf('}', i + 1);
      if (closeIdx > i + 1) {
        const inner = normalized.slice(i + 1, closeIdx);
        const alts = inner
          .split(',')
          .map((alt) =>
            alt
              .split('')
              .map((c) => escapeRegexChar(c))
              .join(''),
          )
          .join('|');
        regex += `(?:${alts})`;
        i = closeIdx + 1;
      } else {
        regex += '\\{';
        i += 1;
      }
    } else {
      regex += escapeRegexChar(ch);
      i += 1;
    }
  }

  regex += '$';
  return new RegExp(regex, 'u');
}

function isInsideCanonicalRoot(candidate: string, canonicalProjectRoot: string): boolean {
  const resolvedCandidate = canonicalPath(candidate);
  return (
    pathsEqual(resolvedCandidate, canonicalProjectRoot) ||
    isPathInside(canonicalProjectRoot, resolvedCandidate)
  );
}

function resolveWatchBaseDir(
  rawBaseUri: unknown,
  defaultRoot: string,
  projectRoot: string,
): string | null {
  const canonicalProjectRoot = canonicalPath(resolve(projectRoot));
  if (typeof rawBaseUri !== 'string' || !rawBaseUri.trim()) {
    const fallback = resolve(defaultRoot);
    return isInsideCanonicalRoot(fallback, canonicalProjectRoot)
      ? canonicalPath(fallback)
      : canonicalProjectRoot;
  }

  let candidate: string;
  try {
    candidate = rawBaseUri.startsWith('file://')
      ? resolve(fileURLToPath(rawBaseUri))
      : resolve(defaultRoot, rawBaseUri);
  } catch {
    return null;
  }

  if (!isInsideCanonicalRoot(candidate, canonicalProjectRoot)) {
    return null;
  }
  return canonicalPath(candidate);
}

export function parseLspWatchers(
  rawWatchers: readonly unknown[],
  defaultRoot: string,
  projectRoot: string,
): readonly ParsedLspWatcherRule[] {
  const rules: ParsedLspWatcherRule[] = [];
  for (const raw of rawWatchers) {
    if (typeof raw !== 'object' || raw === null) continue;
    const rec = raw as Record<string, unknown>;
    const globPattern = rec.globPattern;
    const rawKind = typeof rec.kind === 'number' && rec.kind > 0 ? rec.kind : ALL_WATCH_KINDS;

    if (typeof globPattern === 'string' && globPattern.trim().length > 0) {
      const baseDir = resolveWatchBaseDir(undefined, defaultRoot, projectRoot);
      if (!baseDir) continue;
      const trimmed = globPattern.trim();
      rules.push({
        baseDir,
        pattern: trimmed,
        matcher: compileLspGlobPattern(trimmed),
        kind: rawKind,
      });
    } else if (typeof globPattern === 'object' && globPattern !== null) {
      const rel = globPattern as Record<string, unknown>;
      const pattern = typeof rel.pattern === 'string' ? rel.pattern.trim() : '';
      if (!pattern) continue;
      const baseUri =
        typeof rel.baseUri === 'string'
          ? rel.baseUri
          : typeof rel.baseUri === 'object' && rel.baseUri !== null
            ? (rel.baseUri as { readonly uri?: unknown }).uri
            : undefined;
      const baseDir = resolveWatchBaseDir(baseUri, defaultRoot, projectRoot);
      if (!baseDir) continue;
      rules.push({
        baseDir,
        pattern,
        matcher: compileLspGlobPattern(pattern),
        kind: rawKind,
      });
    }
  }
  return rules;
}

function shouldIgnorePath(absPath: string, watchRoot: string): boolean {
  const rel = relative(watchRoot, absPath).replace(/\\/gu, '/');
  if (!rel || rel.startsWith('..')) return false;
  const parts = rel.split('/');
  for (const part of parts) {
    if (IGNORED_SEGMENTS.has(part)) return true;
  }
  return false;
}

function matchesRule(
  rule: ParsedLspWatcherRule,
  absPath: string,
  changeType: FileChangeType,
): boolean {
  const requiredMask =
    changeType === FileChangeType.Created
      ? WatchKind.Create
      : changeType === FileChangeType.Deleted
        ? WatchKind.Delete
        : WatchKind.Change;
  if ((rule.kind & requiredMask) === 0) return false;

  const normalizedAbs = resolve(absPath);
  if (!pathsEqual(normalizedAbs, rule.baseDir) && !isPathInside(rule.baseDir, normalizedAbs)) {
    return false;
  }
  const rel = relative(rule.baseDir, normalizedAbs).replace(/\\/gu, '/');
  if (!rel) return false;
  if (rule.pattern.startsWith('/')) {
    return rule.matcher.test(normalizedAbs.replace(/\\/gu, '/'));
  }
  return rule.matcher.test(rel);
}

export function createLspFileWatcherBridge(
  options: LspFileWatcherBridgeOptions,
): LspFileWatcherBridge {
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const canonicalProjectRoot = canonicalPath(resolve(options.projectRoot));
  const registrations = new Map<
    string,
    { readonly watchers: readonly FSWatcher[]; readonly rules: readonly ParsedLspWatcherRule[] }
  >();
  const pendingByUri = new Map<string, FileChangeType>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const flushPending = () => {
    flushTimer = null;
    if (disposed || pendingByUri.size === 0) {
      pendingByUri.clear();
      return;
    }
    const changes: FileEvent[] = [];
    for (const [uri, type] of pendingByUri.entries()) {
      changes.push({ uri, type });
    }
    pendingByUri.clear();
    try {
      options.onFileEvents(changes);
    } catch {
      // Isolate callback errors from watcher lifecycle.
    }
  };

  const enqueueEvent = (absPath: string, changeType: FileChangeType) => {
    if (disposed) return;
    const resolvedAbs = resolve(absPath);
    if (
      changeType !== FileChangeType.Deleted &&
      !isInsideCanonicalRoot(resolvedAbs, canonicalProjectRoot)
    ) {
      return;
    }
    const uri = pathToFileURL(resolvedAbs).href;
    const existing = pendingByUri.get(uri);
    if (existing === FileChangeType.Created && changeType === FileChangeType.Changed) {
      // Preserve Created when a newly created file is immediately written.
    } else {
      pendingByUri.set(uri, changeType);
    }
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(flushPending, debounceMs);
    flushTimer.unref?.();
  };

  const closeWatchers = async (watchers: readonly FSWatcher[]) => {
    await Promise.allSettled(watchers.map((watcher) => watcher.close()));
  };

  return {
    register(registrationId, rawWatchers) {
      if (disposed) return;
      const rules = parseLspWatchers(rawWatchers, options.defaultRoot, options.projectRoot);
      if (rules.length === 0) return;

      const existing = registrations.get(registrationId);
      if (existing) {
        registrations.delete(registrationId);
        void closeWatchers(existing.watchers);
      }

      // Group rules by unique baseDir so we open at most one chokidar watcher per base directory.
      const rulesByBaseDir = new Map<string, ParsedLspWatcherRule[]>();
      for (const rule of rules) {
        const list = rulesByBaseDir.get(rule.baseDir) ?? [];
        list.push(rule);
        rulesByBaseDir.set(rule.baseDir, list);
      }

      const fsWatchers: FSWatcher[] = [];
      for (const [baseDir, dirRules] of rulesByBaseDir.entries()) {
        const watcher = chokidarWatch(baseDir, {
          ignoreInitial: true,
          atomic: true,
          persistent: false,
          followSymlinks: false,
          ignored: (watchedPath) => shouldIgnorePath(watchedPath, baseDir),
        });

        const handleEvent = (filePath: string, changeType: FileChangeType) => {
          if (disposed) return;
          for (const rule of dirRules) {
            if (matchesRule(rule, filePath, changeType)) {
              enqueueEvent(filePath, changeType);
              return;
            }
          }
        };

        watcher.on('add', (filePath) => handleEvent(filePath, FileChangeType.Created));
        watcher.on('change', (filePath) => handleEvent(filePath, FileChangeType.Changed));
        watcher.on('unlink', (filePath) => handleEvent(filePath, FileChangeType.Deleted));
        watcher.on('error', () => {
          // Ignore transient watcher errors (e.g. removed directories) without crashing LSP client.
        });
        fsWatchers.push(watcher);
      }

      registrations.set(registrationId, { watchers: fsWatchers, rules });
    },

    async unregister(registrationId) {
      const entry = registrations.get(registrationId);
      if (!entry) return;
      registrations.delete(registrationId);
      await closeWatchers(entry.watchers);
    },

    async dispose() {
      if (disposed) return;
      disposed = true;
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      pendingByUri.clear();
      const allWatchers: FSWatcher[] = [];
      for (const entry of registrations.values()) {
        allWatchers.push(...entry.watchers);
      }
      registrations.clear();
      await closeWatchers(allWatchers);
    },

    getActiveRegistrationCount() {
      return registrations.size;
    },
  };
}
