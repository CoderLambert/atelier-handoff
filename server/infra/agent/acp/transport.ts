/**
 * @file 监督每轮独占的 ACP stdio 进程与官方 SDK 连接。
 * @implementation 限制传入帧数和字节预算，启动超时或中止时停止等待。关闭先送 EOF，再按进程组回收。
 * @updated 2027-01-01T03:05:05+08:00
 */
import { spawn } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import { ndJsonStream, type ClientApp } from '@agentclientprotocol/sdk';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { spawnDetachedOption } from '#server/infra/platform/process.js';
import { hasErrorCode, sleepAbortable } from '#shared/utils/async.js';

function signalGroup(pid: number | undefined, signal: 'SIGTERM' | 'SIGKILL' | 0) {
  if (!pid) return false;
  try {
    return process.kill(-pid, signal);
  } catch (error) {
    if (hasErrorCode(error, 'ESRCH')) return false;
    throw error;
  }
}

async function reap(pid: number | undefined) {
  if (!signalGroup(pid, 'SIGKILL')) return;
  for (let i = 0; i < 50; i++) {
    await sleepAbortable(10);
    if (!signalGroup(pid, 0)) return;
  }
  throw new Error('acp_cleanup_timeout');
}

// ndJsonStream drains its input eagerly. Bound the complete wire, including discarded notifications.
function budget(input: Readable) {
  const chunks = input.iterator();
  let incomplete = false;
  let bytes = 0,
    lines = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) {
        if (incomplete) throw new Error('truncated_frame');
        return controller.close();
      }
      const chunk: unknown = next.value;
      if (!(chunk instanceof Uint8Array)) throw new Error('invalid_chunk');
      if (chunk.length) incomplete = chunk.at(-1) !== 10;
      bytes += chunk.length;
      for (const value of chunk) if (value === 10) lines++;
      if (bytes > 32 * 1024 * 1024 || lines > 32768) throw new Error('acp_overflow');
      controller.enqueue(chunk);
    },
    cancel() {
      input.destroy();
    },
  });
}

export function startAcpTransport(
  app: ClientApp,
  options: {
    executable: string;
    args: string[];
    cwd: string;
    env: NodeJS.ProcessEnv;
  },
) {
  if (process.platform !== 'linux' || process.arch !== 'x64')
    throw new Error('unsupported_platform');
  const child = spawn(options.executable, options.args, {
    cwd: options.cwd,
    env: options.env,
    stdio: 'pipe',
    ...spawnDetachedOption(),
  });
  const scope = new ResourceScope();
  let closing = false;
  const closed = new Promise<void>((resolve, reject) => {
    child.once('close', () => {
      scope.dispose();
      void reap(child.pid).then(resolve, reject);
    });
  });
  void closed.catch(() => connection.close());
  child.stderr.resume();
  const connection = app.connect(
    ndJsonStream(Writable.toWeb(child.stdin), budget(child.stdout), {
      maxMessageBytes: 2 * 1024 * 1024,
    }),
  );
  function close() {
    if (!closing) {
      closing = true;
      connection.close();
      child.stdin.end();
      scope.setTimeout(() => signalGroup(child.pid, 'SIGTERM'), 300);
      scope.setTimeout(() => signalGroup(child.pid, 'SIGKILL'), 1000);
    }
    return closed;
  }
  child.on('error', () => connection.close());
  for (const stream of [child.stdin, child.stdout, child.stderr])
    stream.on('error', () => connection.close());
  child.once('exit', () => scope.setTimeout(() => connection.close(), 250));
  void connection.closed.then(() => {
    void close().catch(() => connection.close());
  });
  return { child, connection, close };
}
