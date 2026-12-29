/**
 * @file 监听 Git 工作目录和元数据的本地变动。
 * @implementation 封装 chokidar 双通道监听、Git 忽略目录刷新、仓库越界路径过滤与 ResourceScope 释放逻辑，供 HTTP SSE 路由薄层订阅。
 * @updated 2026-12-29T02:03:00-08:00
 */
import { basename, isAbsolute, relative, sep } from 'node:path';
import { watch } from 'chokidar';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import type { LocalGit } from './git-cli.js';

const checkoutMetadata = new Set([
  'HEAD',
  'index',
  'config.worktree',
  'MERGE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'rebase-merge',
  'rebase-apply',
  'sequencer',
]);
const sharedMetadata = new Set(['config', 'packed-refs', 'refs', 'reftable']);

export interface GitChangesWatchHandlers {
  onChange: () => void;
  onRestart: (retryMs: number) => void;
}

function segments(root: string, path: string) {
  const name = relative(root, path);
  const parts = name.split(sep);
  return parts[0] === '..' || isAbsolute(name) ? undefined : parts;
}

export function isIgnoredWorktreePath(
  root: string,
  path: string,
  ignoredDirs: ReadonlySet<string>,
): boolean {
  const parts = segments(root, path);
  if (!parts) return true;
  if (parts.includes('.git')) return true;
  const rel = parts.join(sep);
  return ignoredDirs.has(rel);
}

function isInfoExcludePath(commonDir: string, path: string): boolean {
  const parts = segments(commonDir, path);
  return Boolean(parts && parts.length === 2 && parts[0] === 'info' && parts[1] === 'exclude');
}

function metadataPath(git: LocalGit, path: string) {
  if (basename(path).endsWith('.lock')) return false;
  const checkout = segments(git.admin, path)?.[0];
  if (checkout === '' || (checkout && checkoutMetadata.has(checkout))) return true;
  const shared = segments(git.common, path);
  if (!shared) return false;
  const [entry, child, file] = shared;
  if (entry === '' || (entry && sharedMetadata.has(entry))) return true;
  if (entry === 'info') return !child || child === 'exclude';
  return entry === 'worktrees' && (!file || ['HEAD', 'gitdir', 'locked'].includes(file));
}

async function ignoredDirectories(git: LocalGit, signal: AbortSignal) {
  return new Set(
    (
      await git.text(
        ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'],
        { signal },
      )
    )
      .split('\0')
      .filter((path) => path.endsWith('/'))
      .map((path) => path.slice(0, -1).split('/').join(sep)),
  );
}

/**
 * Starts watching a Git worktree and its metadata directories.
 * Returns a ResourceScope that disposes both watchers, timers, and in-flight scans.
 */
export async function watchGitChanges(
  git: LocalGit,
  handlers: GitChangesWatchHandlers,
  signal: AbortSignal,
): Promise<ResourceScope> {
  // Use Git's ignores to skip existing generated directory trees without guessing their names.
  const lifetime = new AbortController();
  const watchSignal = AbortSignal.any([signal, lifetime.signal]);
  const ignored = await ignoredDirectories(git, watchSignal);
  signal.throwIfAborted();

  const options = { persistent: false, followSymlinks: false, ignoreInitial: true, atomic: false };
  const files = watch(git.root, {
    ...options,
    ignored: (path) => isIgnoredWorktreePath(git.root, path, ignored),
  });
  let metadata: ReturnType<typeof watch>;
  try {
    metadata = watch([...new Set([git.common, git.admin])], {
      ...options,
      ignored: (path) => !metadataPath(git, path),
    });
  } catch (error) {
    lifetime.abort();
    void files.close().catch(() => undefined);
    throw error;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let ready = 0;
  function changed() {
    timer ??= setTimeout(() => {
      timer = undefined;
      handlers.onChange();
    }, 160);
  }
  function watchReady() {
    ready++;
    if (ready === 2) changed();
  }
  let refreshing = false;
  let pendingDirectories = false;
  let directoryTimer: ReturnType<typeof setTimeout> | undefined;
  async function refreshDirectories() {
    if (refreshing || watchSignal.aborted) return;
    refreshing = true;
    try {
      do {
        pendingDirectories = false;
        const latest = await ignoredDirectories(git, watchSignal);
        if (watchSignal.aborted) return;
        if ([...latest].some((path) => !ignored.has(path))) {
          // Reconnect closes every descendant watcher, including scans still in flight.
          handlers.onRestart(500);
          return;
        }
      } while (pendingDirectories);
    } catch {
      if (!watchSignal.aborted) handlers.onRestart(10_000);
    } finally {
      refreshing = false;
    }
  }
  files.on('all', (event, path) => {
    if (basename(path) === '.gitignore') handlers.onRestart(500);
    else {
      changed();
      if (event === 'addDir') {
        pendingDirectories = true;
        directoryTimer ??= setTimeout(() => {
          directoryTimer = undefined;
          void refreshDirectories();
        }, 160);
      }
    }
  });
  metadata.on('all', (_event, path) => {
    if (isInfoExcludePath(git.common, path)) handlers.onRestart(500);
    else changed();
  });
  for (const watcher of [files, metadata]) {
    watcher.once('ready', watchReady);
    watcher.on('error', () => handlers.onRestart(10_000));
  }

  const scope = new ResourceScope();
  scope.add(() => {
    lifetime.abort();
    clearTimeout(timer);
    clearTimeout(directoryTimer);
    void Promise.allSettled([files.close(), metadata.close()]);
  });
  return scope;
}
