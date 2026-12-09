/**
 * @file 验证 MCP 连接的内联环境变量与自定义请求头优先级。
 * @implementation 覆盖内联值覆盖本机 envNames、留空回退 readEnv 以及 Authorization 请求头覆盖 tokenEnv。
 * @updated 2026-12-09T01:49:00-06:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveRemoteHeaders, resolveStdioEnv } from './extension-mcp.js';

test('resolveStdioEnv prefers inline env values over envNames host lookup', () => {
  const lookups: string[] = [];
  const secrets: string[] = [];
  const env = resolveStdioEnv(
    {
      type: 'stdio',
      command: '/usr/bin/npx',
      args: ['--yes', '@upstash/context7-mcp@4.9.8'],
      envNames: ['CONTEXT7_API_KEY', 'HOST_ONLY_TOKEN'],
      env: { CONTEXT7_API_KEY: 'inline-secret' },
    },
    (key) => {
      lookups.push(key);
      if (key === 'HOST_ONLY_TOKEN') return 'host-secret';
      throw new Error(`missing ${key}`);
    },
    secrets,
  );

  assert.deepEqual(env, {
    CONTEXT7_API_KEY: 'inline-secret',
    HOST_ONLY_TOKEN: 'host-secret',
  });
  assert.deepEqual(lookups, ['HOST_ONLY_TOKEN']);
  assert.deepEqual(secrets, ['inline-secret']);
});

test('resolveRemoteHeaders skips tokenEnv when inline Authorization header is provided', () => {
  const lookups: string[] = [];
  const secrets: string[] = [];
  const headers = resolveRemoteHeaders(
    {
      type: 'http',
      url: 'https://mcp.example.com/mcp',
      tokenEnv: 'API_TOKEN',
      headers: { authorization: 'Bearer inline-token' },
    },
    (key) => {
      lookups.push(key);
      return 'host-token';
    },
    secrets,
  );

  assert.deepEqual(headers, { authorization: 'Bearer inline-token' });
  assert.deepEqual(lookups, []);
  assert.deepEqual(secrets, ['Bearer inline-token']);
});
