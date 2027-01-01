/**
 * @file 管理配对桌面的本机引擎偏好和登录。
 * @implementation 固定系统、用户和 mise 安装目录候选，兼容旧偏好，新引擎需主动启用。
 * @updated 2027-01-01T21:32:00+08:00
 */
import { accessSync, constants, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { hasErrorCode } from '#shared/utils/async.js';
import {
  localEngineIds,
  type LocalEngines,
  type LocalAction,
} from '#shared/sessions/interop/local.js';
import type { InteropEngine } from '#shared/sessions/interop/http.js';
import {
  atomicWriteRegularFileNoFollow,
  readRegularFileNoFollow,
} from '#server/infra/platform/fs-safe.js';
import { createLocalLogin } from './login.js';

type Key = LocalAction['engine'];
const settings = z.strictObject({
  codex: z.boolean(),
  acp: z.boolean(),
  opencode: z.boolean().default(false),
  pi: z.boolean().default(false),
});
function installed(file: string, automatic = true) {
  try {
    accessSync(file, constants.X_OK);
    const stat = statSync(file);
    if (!automatic) return stat.isFile();
    return (
      stat.isFile() &&
      !(stat.mode & 0o022) &&
      (stat.uid === 0 ||
        stat.uid === process.getuid?.() ||
        (dirname(file) === '/usr/bin' && stat.uid === statSync('/usr/bin').uid))
    );
  } catch {
    return false;
  }
}
export function systemCli(home: string, name: Exclude<Key, 'acp'> | 'copilot') {
  const candidates = [
    '/usr/bin',
    '/usr/local/bin',
    join(home, '.local/bin'),
    join(home, '.npm-global/bin'),
    join(home, '.local/share/mise/installs', name, 'latest/bin'),
    join(home, '.local/share/mise/installs/node/latest/bin'),
    ...(name === 'opencode' ? [join(home, '.opencode/bin')] : []),
  ].map((dir) => join(dir, name));
  // Retry discovery until the first installation. Never silently switch a bound runtime.
  let pinned: string | undefined;
  return () => {
    pinned ??= candidates.find((file) => installed(file));
    return pinned ?? join('/usr/bin', name);
  };
}
type Profile = { executable: string; home: string; automatic: boolean };
export function localControls(
  data: string | undefined,
  profiles: Partial<Record<Key, Profile>>,
  probe: (key: Key, signal: AbortSignal) => Promise<InteropEngine>,
) {
  const file = data && join(data, 'local-engines.json');
  const login = createLocalLogin();
  let prefs = { codex: true, acp: !profiles.acp?.automatic, opencode: false, pi: false };
  let revision = 0;
  let busy = false;
  async function restore() {
    if (!file) return;
    try {
      prefs = settings.parse(
        JSON.parse((await readRegularFileNoFollow(file, { maxBytes: 1024 })).toString()),
      );
    } catch (error) {
      if (!hasErrorCode(error, 'ENOENT'))
        prefs = { codex: false, acp: false, opencode: false, pi: false };
    }
  }
  const ready = restore();
  function present(key: Key) {
    const profile = profiles[key];
    return !!profile && installed(profile.executable, profile.automatic);
  }
  const enabled = (key: Key) => Boolean(profiles[key] && prefs[key]);
  async function change(input: LocalAction, signal: AbortSignal) {
    const { engine, action } = input;
    const profile = profiles[engine];
    if (!file || !profile) throw new AppError('ENGINE_UNAVAILABLE', '本机引擎不可用。', 409);
    if (busy) throw new AppError('ENGINE_BUSY', '正在更新引擎设置。', 409);
    busy = true;
    try {
      if (action === 'enable' || action === 'disable') {
        const value = { ...prefs, [engine]: action === 'enable' };
        await atomicWriteRegularFileNoFollow(file, Buffer.from(JSON.stringify(value)));
        prefs = value;
        revision++;
        if (!prefs.codex) await login.cancel();
        return;
      }
      if (engine !== 'codex' || !profile.automatic)
        throw new AppError('LOGIN_UNAVAILABLE', '请使用原生客户端登录。', 409);
      if (action === 'cancelLogin') {
        await login.cancel();
        revision++;
        return;
      }
      if (
        !enabled(engine) ||
        login.pending() ||
        (await probe(engine, signal)).reason !== 'login_required'
      )
        throw new AppError('LOGIN_UNAVAILABLE', '请重新检测登录状态。', 409);
      signal.throwIfAborted();
      if (!present(engine)) throw new AppError('LOGIN_UNAVAILABLE', '未找到 CLI。', 409);
      login.start(profile.executable, profile.home);
      revision++;
    } finally {
      busy = false;
    }
  }
  async function local(
    signal: AbortSignal,
    input?: LocalAction,
    only?: Key,
  ): Promise<LocalEngines> {
    await ready;
    if (input) await change(input, signal);
    const current = revision;
    const engines = await Promise.all(
      localEngineIds
        .filter((engine) => !only || engine === only)
        .map(async (engine) => {
          const profile = profiles[engine];
          const loginPending = engine === 'codex' && login.pending();
          const found = present(engine);
          const result =
            enabled(engine) && found && !loginPending ? await probe(engine, signal) : undefined;
          return {
            engine,
            source: profile?.automatic ? ('automatic' as const) : ('configured' as const),
            installed: found,
            enabled: enabled(engine),
            available: result?.available ?? false,
            models: result?.models ?? [],
            reason:
              result?.reason ??
              (result?.available
                ? undefined
                : !enabled(engine)
                  ? 'disabled'
                  : !found
                    ? 'missing_cli'
                    : 'login_required'),
            loginPending,
            canLogin:
              engine === 'codex' && !!profile?.automatic && result?.reason === 'login_required',
          };
        }),
    );
    if (current !== revision) throw new AppError('ENGINE_BUSY', '请重新检测。', 409);
    return { engines };
  }
  return {
    ready,
    enabled,
    present,
    local,
    get revision() {
      return revision;
    },
    close: login.close,
  };
}
