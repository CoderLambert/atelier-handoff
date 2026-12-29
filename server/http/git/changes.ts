/**
 * @file 通知 Git 面板已授权工作树的本地变动。
 * @implementation 作为薄 SSE 路由层订阅 git 领域模块的目录监听，并在连接提前关闭、背压或信号中止时立即释放 ResourceScope 防止 watcher 泄漏。
 * @updated 2026-12-29T02:03:00-08:00
 */
import type { ServerResponse } from 'node:http';
import { watchGitChanges, type LocalGit } from '#server/modules/git/index.js';

export async function streamGitChanges(
  git: LocalGit,
  response: ServerResponse,
  streams: Set<ServerResponse>,
  signal: AbortSignal,
  watchImpl: typeof watchGitChanges = watchGitChanges,
) {
  let scope: Awaited<ReturnType<typeof watchGitChanges>> | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    scope?.dispose();
  };

  function send(frame: string) {
    if (response.destroyed || response.writableEnded) {
      dispose();
      return;
    }
    if (response.writableNeedDrain) {
      dispose();
      response.destroy();
      return;
    }
    response.write(frame);
  }

  scope = await watchImpl(
    git,
    {
      onChange: () => send('data: {}\n\n'),
      onRestart: (retry) => {
        send(`retry: ${retry}\n\n`);
        dispose();
        if (!response.destroyed && !response.writableEnded) response.end();
      },
    },
    signal,
  );

  if (signal.aborted || response.destroyed || response.writableEnded) {
    dispose();
    return;
  }

  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  streams.add(response);
  scope.setInterval(() => send(': heartbeat\n\n'), 15_000);
  scope.add(() => streams.delete(response));

  const onAbort = () => dispose();
  signal.addEventListener('abort', onAbort, { once: true });
  scope.add(() => signal.removeEventListener('abort', onAbort));
  response.once('close', dispose);
  send('retry: 2000\n: connected\n\n');
}
