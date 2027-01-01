/**
 * @file 启动单轮 Pi CLI，并通过有界 JSONL 传输 RPC。
 * @implementation 只发送宿主构造的命令，逐条消费标准输出并以进程树为单位关闭，启动和取消都有时限。
 * @updated 2027-01-01T16:40:00+08:00
 */
import { spawn } from 'node:child_process';
import { mkdir, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute } from 'node:path';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { killProcessTree, spawnDetachedOption } from '#server/infra/platform/process.js';

import { hasErrorCode, sleepAbortable } from '#shared/utils/async.js';

// A child may close its stdio and outlive the leader. Never signal the recycled leader PID.
async function reapGroup(pid: number | undefined) {
  if (!pid) return;
  try {
    process.kill(-pid, 'SIGKILL');
    for (let i = 0; i < 50; i++) {
      await sleepAbortable(10);
      process.kill(-pid, 0);
    }
  } catch (error) {
    if (hasErrorCode(error, 'ESRCH')) return;
    throw error;
  }
  throw new Error('pi_cleanup_timeout');
}

const optionsSchema = z.object({
  executable: z.string().refine(isAbsolute),
  home: z.string().refine(isAbsolute),
});
export type Options = z.infer<typeof optionsSchema>;
const frame = z.looseObject({ type: z.string() });
const response = z.object({
  type: z.literal('response'),
  id: z.string(),
  command: z.string(),
  success: z.boolean(),
  data: z.unknown(),
});

async function* readFrames(input: Readable) {
  let total = 0,
    size = 0,
    count = 0;
  let parts: Buffer[] = [];
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for await (const chunk of input) {
    if (!Buffer.isBuffer(chunk) || (total += chunk.length) > 32 * 1024 * 1024)
      throw new Error('pi_overflow');
    for (let offset = 0; offset < chunk.length;) {
      const end = chunk.indexOf(10, offset);
      const part = chunk.subarray(offset, end < 0 ? undefined : end);
      if ((size += part.length) > 4 * 1024 * 1024 || parts.length > 65536)
        throw new Error('pi_overflow');
      parts.push(part);
      if (end < 0) break;
      if (++count > 32768) throw new Error('pi_overflow');
      const data = Buffer.concat(parts, size);
      parts = [];
      size = 0;
      offset = end + 1;
      try {
        yield frame.parse(JSON.parse(decoder.decode(data)));
      } catch {
        throw new Error('pi_invalid_frame');
      }
    }
  }
  throw new Error('pi_disconnected');
}

export async function openRpc(raw: Options, signal: AbortSignal, file?: string) {
  const { home, executable } = optionsSchema.parse(raw);
  if (process.platform !== 'linux' || process.arch !== 'x64')
    throw new Error('unsupported_platform');
  await mkdir(home, { recursive: true, mode: 0o700 });
  const stat = await lstat(home);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o022) !== 0)
    throw new Error('unsafe_profile');
  signal.throwIfAborted();
  const args = [
    '--mode',
    'rpc',
    '--offline',
    '--no-approve',
    '--no-extensions',
    '--no-tools',
    '--no-mcp',
    '--no-context-files',
    '--no-themes',
    '--no-skills',
    '--no-prompt-templates',
    ...(file ? ['--session', file] : ['--no-session']),
  ];
  const child = spawn(executable, args, {
    cwd: home,
    env: { HOME: homedir(), PATH: '/usr/bin:/bin', PI_OFFLINE: '1', PI_SKIP_VERSION_CHECK: '1' },
    stdio: 'pipe',
    ...spawnDetachedOption(),
  });
  const scope = new ResourceScope();
  const startup = new ResourceScope();
  let closing = false;
  const closed = new Promise<void>((resolve, reject) => {
    child.once('close', () => {
      scope.dispose();
      startup.dispose();
      void reapGroup(child.pid).then(resolve, reject);
    });
  });
  // Event callbacks may initiate shutdown before the owner awaits close().
  void closed.catch(() => {});
  function close() {
    if (!closing) {
      closing = true;
      startup.dispose();
      child.stdin.end();
      scope.setTimeout(() => killProcessTree(child.pid), 300);
      scope.setTimeout(() => killProcessTree(child.pid, 'SIGKILL'), 1000);
    }
    return closed;
  }
  const stop = () => {
    void close();
  };
  child.on('error', stop);
  child.once('exit', () => scope.setTimeout(stop, 200));
  child.stderr.resume();
  for (const io of [child.stdin, child.stdout, child.stderr]) io.on('error', stop);
  startup.setTimeout(stop, 10000);
  signal.addEventListener('abort', stop, { once: true });
  startup.add(() => signal.removeEventListener('abort', stop));
  const frames = readFrames(child.stdout);
  function send(type: string, params: Record<string, string> = {}) {
    if (closing || !child.stdin.writable) throw new Error('pi_disconnected');
    child.stdin.write(JSON.stringify({ id: type, type, ...params }) + '\n');
  }
  return {
    close,
    frames,
    send,
    ready: () => startup.dispose(),
    cancel() {
      if (!closing && child.stdin.writable) send('abort');
      scope.setTimeout(stop, 3000);
    },
    async request(type: string, params?: Record<string, string>) {
      send(type, params);
      for (;;) {
        const { value } = await frames.next();
        if (value?.type !== 'response') continue;
        const result = response.safeParse(value);
        if (
          !result.success ||
          result.data.id !== type ||
          result.data.command !== type ||
          !result.data.success
        )
          throw new Error('pi_request_failed');
        return result.data.data;
      }
    },
  };
}
