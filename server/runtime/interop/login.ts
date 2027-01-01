/**
 * @file 监督用户显式启动的本机 Codex 浏览器登录。
 * @implementation 固定官方提供方和桌面环境白名单，忽略全部标准流，独占登录进程并在超时、取消和关闭时回收进程组。
 * @updated 2027-01-01T13:39:00+08:00
 */
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { isAbsolute } from 'node:path';
import { AppError } from '#shared/errors.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { killProcessTree, spawnDetachedOption } from '#server/infra/platform/process.js';

function launch(executable: string, home: string) {
  const cwd = homedir();
  if (![cwd, home, executable].every(isAbsolute)) throw new Error('invalid_path');
  const env: NodeJS.ProcessEnv = { HOME: cwd, CODEX_HOME: home, PATH: '/usr/bin:/bin' };
  for (const key of [
    'DISPLAY',
    'WAYLAND_DISPLAY',
    'XAUTHORITY',
    'XDG_RUNTIME_DIR',
    'XDG_CURRENT_DESKTOP',
    'DBUS_SESSION_BUS_ADDRESS',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const child = spawn(
    executable,
    [
      'login',
      '-c',
      'model_provider="openai"',
      '-c',
      'chatgpt_base_url="https://chatgpt.com/backend-api/"',
      '-c',
      'openai_base_url="https://api.openai.com/v1"',
    ],
    {
      ...spawnDetachedOption(),
      cwd,
      env,
      stdio: 'ignore',
    },
  );
  // spawn failure is also emitted asynchronously and may contain local paths.
  child.once('error', () => {});
  if (!child.pid) throw new Error('spawn_failed');
  return child;
}

export function createLocalLogin() {
  let active: { stop: () => Promise<void> } | undefined;
  let closed = false;

  // The caller must first confirm login_required. Native login revokes prior credentials.
  function start(executable: string, home: string) {
    if (closed) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
    if (active) throw new AppError('LOGIN_PENDING', '正在等待浏览器登录。', 409);
    let child: ReturnType<typeof launch>;
    try {
      child = launch(executable, home);
    } catch {
      throw new AppError('LOGIN_UNAVAILABLE', '无法启动本机登录。', 409);
    }
    const lifetime = new ResourceScope();
    let stopping = false;
    const done = new Promise<void>((resolve) => {
      child.once('close', () => {
        lifetime.dispose();
        // A launcher can exit on SIGTERM while a helper still owns the callback port.
        // Once the leader exits, never fall back to a potentially reused individual PID.
        if (stopping && child.pid && process.platform !== 'win32') {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            // The process group normally exits with the leader.
          }
        }
        active = undefined;
        resolve();
      });
    });
    function stop() {
      if (!stopping) {
        stopping = true;
        killProcessTree(child.pid, 'SIGTERM');
        lifetime.setTimeout(() => killProcessTree(child.pid, 'SIGKILL'), 750);
      }
      return done;
    }
    active = { stop };
    lifetime.setTimeout(() => void stop(), 5 * 60_000);
  }

  async function cancel() {
    await active?.stop();
  }

  return {
    start,
    pending: () => Boolean(active),
    cancel,
    close() {
      closed = true;
      return cancel();
    },
  };
}
