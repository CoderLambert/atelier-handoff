/**
 * @file 为本机登录生成仅对当前 CLI 进程有效的配置。
 * @implementation 有界读取个人和工作目录 TOML，仅使用合规的 MCP 键，保留有效配置复核。覆盖自定义地址，由 CLI 按登录类型选路。
 * @updated 2027-01-01T16:47:00+08:00
 */
import { lstatSync, openSync, closeSync, constants, fstatSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { z } from 'zod';
import { hasErrorCode } from '#shared/utils/async.js';

const servers = z.object({
  mcp_servers: z
    .record(z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/u), z.object({ url: z.string().optional() }))
    .optional(),
});
function entries(home: string) {
  const fd = openSync(
    join(home, 'config.toml'),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('unsupported_profile');
    const bytes = Buffer.alloc(stat.size);
    if (readSync(fd, bytes) !== bytes.length) throw new Error('unsupported_profile');
    return Object.entries(servers.parse(parse(bytes.toString())).mcp_servers ?? {});
  } finally {
    closeSync(fd);
  }
}
export function personalOverrides(home: string, cwd?: string) {
  const keys = new Set<string>();
  const placeholders: string[] = [];
  const project = cwd && join(cwd, '.codex');
  for (const dir of new Set([home, project])) {
    if (!dir) continue;
    try {
      if (dir !== home && !lstatSync(dir).isDirectory()) throw new Error('unsupported_profile');
      for (const [key, server] of entries(dir)) {
        // account/read validates CLI overrides before loading project settings.
        // A disabled project-only entry needs a transport even at that stage.
        if (dir !== home && !keys.has(key)) {
          const transport =
            server.url !== undefined ? 'url="http://127.0.0.1:1/"' : 'command="/usr/bin/false"';
          placeholders.push('mcp_servers.' + key + '.' + transport);
        }
        keys.add(key);
      }
    } catch (error) {
      if (!hasErrorCode(error, 'ENOENT')) throw new Error('unsupported_profile');
    }
  }
  if (keys.has('atelier')) throw new Error('mcp_conflict');
  if (keys.size > 256) throw new Error('unsupported_profile');
  return [
    'notify=[]',
    'model_provider="openai"',
    'chatgpt_base_url="https://chatgpt.com/backend-api/"',

    // Codex 0.180 treats a blank override as native routing for the active auth type.
    'openai_base_url=""',
    ...placeholders,
    ...Array.from(keys).map((key) => 'mcp_servers.' + key + '.enabled=false'),
  ].flatMap((option) => ['-c', option]);
}
