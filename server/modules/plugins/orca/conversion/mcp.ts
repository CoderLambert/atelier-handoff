/**
 * @file Projects independent declarative Orca MCP endpoints for user review.
 * @implementation Emits import text for public HTTPS endpoints with no embedded credentials, commands or environment.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { z } from 'zod';
import {
  isCloudMetadataIpOrHost,
  isIpLiteralHost,
  isLoopbackOrLocalhostHost,
} from '#shared/security/url-guard.js';
const endpoints = z
  .array(
    z.strictObject({
      name: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/u),
      url: z.string().max(2048),
    }),
  )
  .min(1)
  .max(32);
export function convertMcp(config: unknown) {
  const servers = new Map<string, { type: 'http'; url: string }>();
  for (const e of endpoints.parse(config)) {
    const u = new URL(e.url);
    if (
      servers.has(e.name) ||
      ['constructor', 'prototype'].includes(e.name) ||
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !u.hostname.includes('.') ||
      isIpLiteralHost(u.hostname) ||
      isLoopbackOrLocalhostHost(u.hostname) ||
      isCloudMetadataIpOrHost(u.hostname) ||
      /\.(?:internal|local|localhost)$/iu.test(u.hostname)
    )
      throw new Error('invalid_mcp');
    servers.set(e.name, { type: 'http', url: u.href });
  }
  return JSON.stringify({ mcpServers: Object.fromEntries(servers) }, null, 2);
}
