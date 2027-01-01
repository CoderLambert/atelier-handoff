/**
 * @file 管理单个 Codex app-server 的 stdio 生命周期。
 * @implementation 在握手前安装有界 JSONL 解码器，将受监督进程交给本轮通道核验，统一清理超时和进程组，元数据连接仅允许握手与列举已安装插件。仅允许会话进程启用原生 Shell。仅显式绑定规范项目根的专用配置可使用原生扩展。
 * @updated 2027-01-01T20:25:00+08:00
 */
import { personalOverrides } from './personal.js';
import { realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { z } from 'zod';
import { hasErrorCode, sleepAbortable } from '#shared/utils/async.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { killProcessTree, spawnDetachedOption } from '#server/infra/platform/process.js';

const maxBytes = 4 * 1024 * 1024;
const id = z.union([z.int(), z.string().min(1).max(256)]);
const incoming = z.object({
  method: z.string().min(1).max(256),
  params: z.unknown(),
  id: id.optional(),
});
export type CodexMessage = z.infer<typeof incoming>;
const response = z.object({
  id: z.int(),
  result: z.unknown().optional(),
  error: z.object({ code: z.int() }).optional(),
});
type Pending = {
  accept: (value: unknown) => void;
  reject: (error: Error) => void;
  scope: ResourceScope;
};

// close can fire while a helper still owns a process-group slot but no pipe.
// After reaping the leader, never fall back to signaling an individual (possibly reused) PID.
async function reapGroup(pid: number | undefined) {
  if (!pid || process.platform === 'win32') return;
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
  throw new Error('process_group_cleanup_timeout');
}

export function startCodexTransport(options: {
  executable: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  personal?: boolean;
  trustedRoot?: string;
  validateTrust?: (cwd: string) => boolean;
  controlled?: boolean;
  metadataOnly?: boolean;
  nativeShell?: boolean;
  signal?: AbortSignal;
  receive: (message: CodexMessage, bytes: number) => void;
  disconnected: (reason: string) => void;
}) {
  if (options.metadataOnly && (!options.controlled || !options.personal || !options.env.CODEX_HOME))
    throw new Error('unsafe_profile');
  const trusted = options.trustedRoot !== undefined;
  if (
    trusted &&
    (options.personal ||
      options.metadataOnly ||
      !options.controlled ||
      !options.env.CODEX_HOME ||
      options.cwd !== options.trustedRoot ||
      realpathSync.native(options.cwd) !== options.cwd ||
      (options.validateTrust && !options.validateTrust(options.cwd)))
  )
    throw new Error('unsafe_profile');
  const optionsForHost = options.controlled
    ? ['shell_tool', 'hooks', 'plugins', 'apps'].flatMap((name) => [
        '-c',
        'features.' +
          name +
          '=' +
          String(
            options.metadataOnly
              ? name === 'plugins'
              : (options.nativeShell === true && name === 'shell_tool') ||
                  (trusted && (name === 'hooks' || name === 'plugins')),
          ),
      ])
    : [];
  if (options.personal && options.env.CODEX_HOME)
    optionsForHost.push(...personalOverrides(options.env.CODEX_HOME, options.cwd));
  const child = spawn(options.executable, ['app-server', '--stdio', ...optionsForHost], {
    ...spawnDetachedOption(),
    cwd: options.cwd,
    env: options.env,
    stdio: 'pipe',
  });
  const pending = new Map<number, Pending>();
  const lifetime = new ResourceScope();
  const teardown = new ResourceScope();
  let sequence = 0;
  let reason: string | undefined;
  const closed = new Promise<void>((resolve) => {
    child.once('close', () => {
      teardown.dispose();
      stop('disconnected');
      resolve(reapGroup(child.pid));
    });
  });
  // An unsolicited exit may precede the caller awaiting close().
  void closed.catch(() => options.disconnected('process_group_cleanup_failed'));
  function stop(cause: string) {
    if (reason) return;
    reason = cause;
    lifetime.dispose();
    for (const request of pending.values()) {
      request.scope.dispose();
      request.reject(new Error(cause));
    }
    pending.clear();
    child.stdin.end();
    // EOF gives the server an opportunity to flush the rollout before escalation.
    teardown.setTimeout(() => killProcessTree(child.pid, 'SIGTERM'), 250);
    teardown.setTimeout(() => killProcessTree(child.pid, 'SIGKILL'), 750);
    options.disconnected(cause);
  }
  function send(frame: object) {
    if (
      options.metadataOnly &&
      !z
        .object({
          method: z.enum(['initialize', 'initialized', 'account/read', 'plugin/installed']),
        })
        .safeParse(frame).success
    ) {
      stop('metadata_only');
      throw new Error('metadata_only');
    }
    if (reason) throw new Error(reason);
    const line = JSON.stringify(frame) + '\n';
    if (child.stdin.writableLength + Buffer.byteLength(line) > maxBytes) {
      stop('outbound_overflow');
      throw new Error('outbound_overflow');
    }
    child.stdin.write(line);
  }
  function request<T>(method: string, params: object, schema: z.ZodType<T>) {
    return new Promise<T>((resolve, reject) => {
      if (reason) {
        reject(new Error(reason));
        return;
      }
      if (pending.size >= 32) {
        reject(new Error('too_many_requests'));
        return;
      }
      const id = ++sequence;
      const scope = new ResourceScope();
      scope.setTimeout(() => stop('request_timeout'), options.timeoutMs);
      pending.set(id, {
        scope,
        reject,
        accept(value) {
          const parsed = schema.safeParse(value);
          if (parsed.success) resolve(parsed.data);
          else {
            reject(new Error('invalid_response'));
            stop('invalid_response');
          }
        },
      });
      try {
        send({ id, method, params });
      } catch {
        stop('write_failed');
      }
    });
  }
  const decoder = new TextDecoder('utf8', { fatal: true });
  function dispatch(bytes: Buffer) {
    const frame: unknown = JSON.parse(decoder.decode(bytes));
    const message = incoming.safeParse(frame);
    if (message.success) {
      options.receive(message.data, bytes.length);
      return;
    }
    const reply = response.parse(frame);
    if (Object.hasOwn(reply, 'result') === Boolean(reply.error))
      throw new Error('invalid_response');
    const entry = pending.get(reply.id);
    if (!entry) return;
    pending.delete(reply.id);
    entry.scope.dispose();
    if (reply.error) entry.reject(new Error('codex_rpc_' + reply.error.code));
    else entry.accept(reply.result);
  }

  // Unlike readline, an unterminated tail must never count as a successful last frame.
  let parts: Buffer[] = [];
  let size = 0;
  child.stdout.on('data', (chunk: Buffer) => {
    try {
      for (let offset = 0; offset < chunk.length && !reason;) {
        const end = chunk.indexOf(10, offset);
        const part = chunk.subarray(offset, end < 0 ? undefined : end);
        size += part.length;
        if (size > maxBytes || parts.length > 65536) return stop('frame_overflow');
        parts.push(part);
        if (end < 0) return;
        dispatch(Buffer.concat(parts, size));
        parts = [];
        size = 0;
        offset = end + 1;
      }
    } catch {
      stop('invalid_frame');
    }
  });
  child.stdout.once('end', () => stop(size ? 'truncated_frame' : 'disconnected'));
  child.stderr.resume();
  child.on('error', (error: NodeJS.ErrnoException) =>
    stop(error.code === 'ENOENT' ? 'missing_cli' : 'process_failed'),
  );
  // exit can precede stdout drain. Bound the wait if a descendant inherited the pipe.
  child.once('exit', () => lifetime.setTimeout(() => stop('disconnected'), 250));
  for (const stream of [child.stdin, child.stdout, child.stderr])
    stream.on('error', () => stop('disconnected'));
  const abort = () => stop('aborted');
  options.signal?.addEventListener('abort', abort, { once: true });
  lifetime.add(() => options.signal?.removeEventListener('abort', abort));
  if (options.signal?.aborted) abort();
  return {
    child,
    request,
    send,
    close(cause = 'closed') {
      stop(cause);
      return closed;
    },
  };
}
