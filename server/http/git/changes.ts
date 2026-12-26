/**
 * @file 通知 Git 面板已授权工作树的本地变动。
 * @implementation 分别监听工作目录和 Git 元数据，合并无路径的 SSE 通知并随请求释放监听。
 * @updated 2026-12-26T01:24:00-06:00
 */
import type { ServerResponse } from 'node:http';
import { basename, isAbsolute, relative, sep } from 'node:path';
import { watch } from 'chokidar';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import type { LocalGit } from '#server/modules/git/index.js';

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

function segments(root: string, path: string) {
  const name = relative(root, path);
  const parts = name.split(sep);
  return parts[0] === '..' || isAbsolute(name) ? undefined : parts;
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

export async function streamGitChanges(
  git: LocalGit,
  response: ServerResponse,
  streams: Set<ServerResponse>,
  signal: AbortSignal,
) {
  // Use Git's ignores to skip existing generated directory trees without guessing their names.
  const lifetime = new AbortController();
  const watchSignal = AbortSignal.any([signal, lifetime.signal]);
  const ignored = await ignoredDirectories(git, watchSignal);
  signal.throwIfAborted();

  const options = { persistent: false, followSymlinks: false, ignoreInitial: true, atomic: false };
  const files = watch(git.root, {
    ...options,
    ignored: (path) => {
      const name = relative(git.root, path);
      return name.split(sep).includes('.git') || ignored.has(name);
    },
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
  function send(frame: string) {
    if (response.destroyed || response.writableEnded) return;
    if (response.writableNeedDrain) response.destroy();
    else response.write(frame);
  }
  function changed() {
    timer ??= setTimeout(() => {
      timer = undefined;
      send('data: {}\n\n');
    }, 160);
  }
  function watchReady() {
    ready++;
    if (ready === 2) changed();
  }
  function restart(retry: number) {
    send(`retry: ${retry}\n\n`);
    response.end();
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
          restart(500);
          return;
        }
      } while (pendingDirectories);
    } catch {
      if (!watchSignal.aborted) restart(10_000);
    } finally {
      refreshing = false;
    }
  }
  files.on('all', (event, path) => {
    if (basename(path) === '.gitignore') restart(500);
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
    if (path === git.common + sep + 'info' + sep + 'exclude') restart(500);
    else changed();
  });
  for (const watcher of [files, metadata]) {
    watcher.once('ready', watchReady);
    watcher.on('error', () => restart(10_000));
  }
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  streams.add(response);
  const scope = new ResourceScope();
  scope.setInterval(() => send(': heartbeat\n\n'), 15_000);
  scope.add(() => {
    lifetime.abort();
    clearTimeout(timer);
    clearTimeout(directoryTimer);
    streams.delete(response);
    void Promise.allSettled([files.close(), metadata.close()]);
  });
  response.once('close', () => scope.dispose());
  send('retry: 2000\n: connected\n\n');
}
