/**
 * @file 通知 Git 面板已授权工作树的本地变动。
 * @implementation 作为薄 SSE 路由层订阅 git 领域模块的目录监听，并随请求生命周期释放 ResourceScope。
 * @updated 2026-12-27T01:57:00-06:00
 */
import type { ServerResponse } from 'node:http';
import { watchGitChanges, type LocalGit } from '#server/modules/git/index.js';

export async function streamGitChanges(
  git: LocalGit,
  response: ServerResponse,
  streams: Set<ServerResponse>,
  signal: AbortSignal,
) {
  function send(frame: string) {
    if (response.destroyed || response.writableEnded) return;
    if (response.writableNeedDrain) response.destroy();
    else response.write(frame);
  }
  const scope = await watchGitChanges(
    git,
    {
      onChange: () => send('data: {}\n\n'),
      onRestart: (retry) => {
        send(`retry: ${retry}\n\n`);
        response.end();
      },
    },
    signal,
  );
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  streams.add(response);
  scope.setInterval(() => send(': heartbeat\n\n'), 15_000);
  scope.add(() => streams.delete(response));
  response.once('close', () => scope.dispose());
  send('retry: 2000\n: connected\n\n');
}
