/**
 * @file OpenCode 原生数据与隔离配置的启动边界。
 * @implementation 只向 CLI 提供原生数据根与宿主拥有的隔离目录，禁止项目配置和外部工具。
 * @updated 2027-01-01T16:19:00+08:00
 */
import { createHash } from 'node:crypto';
import { lstat, mkdir, realpath, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { hasErrorCode } from '#shared/utils/async.js';
import { identifier } from '#shared/sessions/interop/binding.js';
import type { EngineContext } from '../router/types.js';
import { AcpError } from '../acp/profile.js';

export type Options = { executable: string; home: string };
export async function launch({ executable, home }: Options, ctx?: EngineContext) {
  if (!isAbsolute(executable) || !isAbsolute(home) || home === homedir() || home === '/')
    throw new AcpError('unsafe_profile');
  const key = ctx
    ? createHash('sha256')
        .update(JSON.stringify([ctx.binding.sessionId, ctx.run.projectId, ctx.workingDirectory]))
        .digest('hex')
    : 'probe';
  const cwd = join(home, key);
  for (const dir of [home, cwd]) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const st = await lstat(dir);
    if (
      !st.isDirectory() ||
      st.uid !== process.getuid?.() ||
      (st.mode & 0o022) !== 0 ||
      (await realpath(dir)) !== dir
    )
      throw new AcpError('unsafe_profile');
  }
  for (const path of [
    join(home, '.config/opencode'),
    join(home, '.agents'),
    join(home, '.claude'),
    '/etc/opencode',
    cwd,
  ]) {
    try {
      if ((await realpath(path)) !== path || (await readdir(path)).length)
        throw new AcpError('unsafe_profile');
    } catch (error) {
      if (!hasErrorCode(error, 'ENOENT')) throw new AcpError('unsafe_profile');
    }
  }
  const data = process.env.XDG_DATA_HOME || join(homedir(), '.local/share');
  if (!isAbsolute(data)) throw new AcpError('unsafe_profile');
  return {
    executable,
    args: ['acp'],
    cwd,
    env: {
      HOME: home,
      PATH: '/usr/bin:/bin',
      XDG_DATA_HOME: data,
      OPENCODE_DISABLE_AUTOUPDATE: '1',
      OPENCODE_DISABLE_MODELS_FETCH: '1',
      OPENCODE_DISABLE_CLAUDE_CODE: '1',
      OPENCODE_DISABLE_PROJECT_CONFIG: '1',
      OPENCODE_CONFIG_PROJECT_DISABLE: '1',
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        permissions: [{ action: '*', resource: '*', effect: 'deny' }],
        automations: false,
        snapshots: false,
      }),
    },
  };
}

const entry = z.object({ id: z.string(), currentValue: z.unknown(), options: z.unknown() });
export function readModels(result: unknown) {
  const configs = z.object({ configOptions: z.array(entry).max(128) }).parse(result).configOptions;
  const selected = configs.filter((x) => x.id === 'model');
  if (selected.length !== 1) throw new AcpError('no_models');
  const models = z
    .array(z.object({ value: identifier }))
    .max(2048)
    .parse(selected[0]?.options)
    .map((o) => o.value);
  if (!models.length) throw new AcpError('no_models');
  return { models, current: selected[0]?.currentValue };
}
