/**
 * @file 通过 Codex 原生技能目录投影可用技能并解析会话命令。
 * @implementation 未信任时保持插件关闭，仅向当前进程注册启用插件的技能根。只接受列表里的路径，协作模式沿用原生指令。协作模式同步当前显式推理强度。可信项目直接使用原生插件技能。
 * @updated 2027-01-01T20:57:22+08:00
 */
import type { CodexEffort } from '#shared/sessions/interop/codex.js';
import { realpath, readdir } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { z } from 'zod';
import { startCodexTransport } from '#server/infra/agent/codex/transport.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { handshake } from './profile.js';
import type { Input, Transport, CodexOptions } from './types.js';

const segment = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127}$/u;
const config = z.object({
  config: z.object({ plugins: z.record(z.string(), z.unknown()).nullish() }),
});
const skill = z.object({
  enabled: z.boolean(),
  name: z.string(),
  description: z.string(),
  path: z.string(),
});
const listing = z.object({
  data: z.array(z.object({ cwd: z.string(), skills: z.array(skill).max(4096) })).length(1),
});

type Source = Pick<
  CodexOptions,
  'env' | 'executable' | 'personal' | 'trustedRoot' | 'codexMode'
> & {
  signal?: AbortSignal;
};
export const installed = z.object({
  marketplaces: z
    .array(
      z.object({
        plugins: z
          .array(
            z.object({
              id: z.string(),
              installed: z.boolean(),
              enabled: z.boolean(),
              localVersion: z.string().nullish(),
            }),
          )
          .max(512),
      }),
    )
    .max(128),
});
async function nativePlugins(source: Source, cwd: string) {
  const plugins = new Map<string, string | null>();
  if (!source.personal || !source.executable) return plugins;
  source.signal?.throwIfAborted();
  const metadata = startCodexTransport({
    controlled: true,
    metadataOnly: true,
    personal: true,
    executable: source.executable,
    env: source.env,
    cwd,
    signal: source.signal,
    timeoutMs: 8000,
    receive(message) {
      if (message.id !== undefined) void metadata.close('metadata_only');
    },
    disconnected() {},
  });
  try {
    await handshake(metadata);
    const catalog = await metadata.request('plugin/installed', { cwds: [cwd] }, installed);
    for (const market of catalog.marketplaces)
      for (const plugin of market.plugins) {
        plugins.set(
          plugin.id,
          plugin.installed && plugin.enabled ? (plugin.localVersion ?? '') : null,
        );
      }
  } finally {
    await metadata.close();
  }
  return plugins;
}
async function pluginRoots(transport: Transport, cwd: string, source: Source) {
  const home = source.env.CODEX_HOME;
  const response = await transport.request('config/read', { cwd, includeLayers: false }, config);
  const roots: string[] = [];
  const plugins = await nativePlugins(source, cwd);
  for (const [id, value] of Object.entries(response.config.plugins ?? {})) {
    if (!z.object({ enabled: z.literal(true) }).safeParse(value).success) plugins.set(id, null);
    else if (!plugins.has(id)) plugins.set(id, '');
  }
  if (plugins.size > 512) throw new Error('too_many_plugins');
  for (const [id, version] of plugins) {
    if (version === null) continue;
    const [name, market, more] = id.split('@');
    if (!name || !market || more !== undefined || !segment.test(name) || !segment.test(market))
      continue;
    const base = join(home, 'plugins/cache', market, name);
    if ((await realpath(base).catch(() => null)) !== base) continue;
    const versions = (await readdir(base, { withFileTypes: true })).filter(
      (v) => v.isDirectory() && segment.test(v.name) && (!version || version === v.name),
    );
    if (versions.length !== 1 || !versions[0]) continue;
    const path = join(base, versions[0].name, 'skills');
    if ((await realpath(path).catch(() => null)) === path) roots.push(path);
  }
  return roots;
}

export async function listSkills(transport: Transport, cwd: string, source: Source) {
  const extraRoots = source.trustedRoot ? [] : await pluginRoots(transport, cwd, source);
  if (extraRoots.length)
    await transport.request('skills/extraRoots/set', { extraRoots }, z.object({}));
  const { data } = await transport.request(
    'skills/list',
    { cwds: [cwd], forceReload: true },
    listing,
  );
  const first = data[0];
  if (first?.cwd !== cwd) throw new Error('cwd_mismatch');
  const found = new Map<string, z.infer<typeof skill>>();
  for (const item of first.skills) {
    if (
      !item.enabled ||
      !isAbsolute(item.path) ||
      item.path.length > 4096 ||
      redactSecrets(item.name, 'checkpoint') !== item.name ||
      !/^[-\w.:]{1,160}$/u.test(item.name)
    )
      continue;
    if (!found.has(item.name)) found.set(item.name, item);
  }
  return found;
}

export async function commandInput(
  transport: Transport,
  cwd: string,
  source: Source,
  input: Extract<Input, { type: 'start' }>,
  effort?: CodexEffort,
) {
  const prefix = /^\s*\/(plan|default)(?:\s+|$)/u.exec(input.text);
  const mode = prefix?.[1] ?? source.codexMode;
  const text = prefix ? input.text.slice(prefix[0].length) : input.text;
  if (mode && (!text.trim() || !input.model)) throw new Error('invalid_input');
  const names = new Set(
    Array.from(text.matchAll(/(?:^|\s)\$([-\w.:]{1,160})(?=$|[\s,，。!?！？])/gu), (m) => m[1]),
  );
  const skills = names.size ? await listSkills(transport, cwd, source) : undefined;
  const selected = [];
  for (const name of names) {
    const item = name && skills?.get(name);
    if (item) selected.push({ type: 'skill', name: item.name, path: item.path });
  }
  return {
    input: [{ type: 'text', text }, ...selected],
    ...(mode && {
      collaborationMode: {
        mode,
        settings: { model: input.model, developer_instructions: null, reasoning_effort: effort },
      },
    }),
  };
}
