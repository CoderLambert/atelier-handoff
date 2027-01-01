/**
 * @file 读取 Codex 扩展目录，不转发命令、参数、地址或身份信息。
 * @implementation 复用原生技能列表；可信项目按分类解析原生结果，各类独立降级，最多公开 128 个合规名称。
 * @updated 2027-01-01T20:25:00+08:00
 */
import { z } from 'zod';
import type { CodexExtensions } from '#shared/sessions/interop/codex.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { CodexProfile } from './factory.js';
import { installed, listSkills } from './skills.js';
import { cursor, type Transport } from './types.js';

const servers = z.object({
  data: z.array(z.object({ name: z.string() })).max(128),
  nextCursor: cursor,
});
const hooks = z.object({
  data: z
    .array(
      z.object({
        cwd: z.string(),
        hooks: z
          .array(
            z.object({
              eventName: z.enum([
                'preModelRequest',
                'postModelRequest',
                'preToolUse',
                'permissionRequest',
                'postToolUse',
                'preCompact',
                'postCompact',
                'sessionStart',
                'sessionEnd',
                'userPromptSubmit',
                'subagentStart',
                'subagentStop',
                'stop',
                'interrupt',
              ]),
              trustStatus: z.enum(['managed', 'untrusted', 'trusted', 'modified']),
            }),
          )
          .max(4096),
        errors: z.array(z.unknown()).optional(),
      }),
    )
    .length(1),
});
function names(values: Iterable<string>, pattern: RegExp) {
  const result = new Set<string>();
  for (const name of values) {
    if (name.length <= 160 && pattern.test(name) && redactSecrets(name, 'checkpoint') === name)
      result.add(name);
    if (result.size === 128) break;
  }
  return [...result];
}
async function listServers(transport: Transport) {
  const found = new Set<string>();
  const seen = new Set<string>();
  let next: string | null = null;
  do {
    const page: z.infer<typeof servers> = servers.parse(
      await transport.request(
        'mcpServerStatus/list',
        { detail: 'toolsAndAuthOnly', limit: 128, cursor: next },
        z.unknown(),
      ),
    );
    for (const server of page.data) if (server.name !== 'atelier') found.add(server.name);
    next = page.nextCursor;
    if (next && (seen.has(next) || seen.size >= 10)) return null;
    if (next) seen.add(next);
  } while (next && found.size < 128);
  return names(found, /^[a-zA-Z0-9_-]+$/u);
}
async function listPlugins(transport: Transport, cwd: string) {
  const response = installed
    .extend({ marketplaceLoadErrors: z.array(z.unknown()).optional() })
    .parse(await transport.request('plugin/installed', { cwds: [cwd] }, z.unknown()));
  if (response.marketplaceLoadErrors?.length) return null;
  return names(
    response.marketplaces.flatMap((m) =>
      m.plugins.filter((p) => p.installed && p.enabled).map((p) => p.id),
    ),
    /^[\w-][\w.-]*@[\w-][\w.-]*$/u,
  );
}
async function listHooks(transport: Transport, cwd: string) {
  const [result] = hooks.parse(
    await transport.request('hooks/list', { cwds: [cwd] }, z.unknown()),
  ).data;
  if (!result || result.cwd !== cwd || result.errors?.length) return null;
  return result.hooks.slice(0, 128).map((h) => h.eventName + ' · ' + h.trustStatus);
}
export async function listExtensions(
  transport: Transport,
  cwd: string,
  profile: CodexProfile,
  signal: AbortSignal,
): Promise<CodexExtensions> {
  const trusted = profile.trustedRoot === cwd;
  const [skills, plugins, mcp, hookNames] = await Promise.all([
    listSkills(transport, cwd, { ...profile, signal })
      .then((list) => names(list.keys(), /^[\w-][\w.:-]*$/u))
      .catch(() => null),
    trusted ? listPlugins(transport, cwd).catch(() => null) : null,
    trusted ? listServers(transport).catch(() => null) : null,
    trusted ? listHooks(transport, cwd).catch(() => null) : null,
  ]);
  return { trusted, skills, plugins, mcp, hooks: hookNames };
}
