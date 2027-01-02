/**
 * @file 验证外部 MCP 生态边缘适配转换器与扩展传输契约。
 * @implementation 覆盖 Claude Code、WorkBuddy JSONC、OpenClaw、mcporter、Cursor 与 Codex TOML 归一化、PATH 解析、跨客户端发现及 SSE/内联 env 校验。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { validateExtensionInput } from '../../shared/extensions/extensions.js';
import { mcpParseResponseSchema } from '#shared/extensions/mcp-adapters.js';
import {
  discoverExternalClientMcps,
  normalizeExternalMcpText,
} from '../../server/infra/skills/mcp-adapters.js';

const mockResolve = (cmd: string) =>
  cmd === 'node' || cmd === 'openwiki' || cmd === 'npx' ? `/usr/local/bin/${cmd}` : null;

test('shared extension schema accepts inline stdio env, http headers, and sse transport', () => {
  const stdio = validateExtensionInput({
    kind: 'mcp',
    name: 'netease-163-mail',
    description: '163 mail',
    enabled: true,
    transport: {
      type: 'stdio',
      command: '/usr/local/bin/node',
      args: ['/opt/163-mail-mcp/dist/index.js'],
      envNames: [],
      env: { MAIL_USER: 'test@163.com', MAIL_AUTH_CODE: 'secret-code' },
    },
  });
  assert.equal(stdio.ok, true);

  const sse = validateExtensionInput({
    kind: 'mcp',
    name: 'legacy-sse',
    description: '',
    enabled: true,
    transport: {
      type: 'sse',
      url: 'https://mcp.example.com/sse',
      headers: { 'X-API-Key': 'token-123' },
    },
  });
  assert.equal(sse.ok, true);
});

test('normalizeExternalMcpText parses WorkBuddy JSONC, OpenClaw mcp.servers, mcporter baseUrl, and Codex TOML', () => {
  const workbuddyJsonc = `{
    // WorkBuddy custom MCP
    "mcpServers": {
      "netease-163-mail": {
        "type": "stdio",
        "command": "node",
        "args": ["/abs/dist/index.js"],
        "env": {
          "MAIL_USER": "demo@163.com",
          "MAIL_AUTH_CODE": "auth123",
        },
      },
    },
  }`;
  const wb = normalizeExternalMcpText(workbuddyJsonc, {
    source: 'workbuddy',
    resolveCommand: mockResolve,
  });
  assert.equal(wb.length, 1);
  assert.equal(wb[0]!.valid, true);
  assert.equal(wb[0]!.transport.type, 'stdio');
  if (wb[0]!.transport.type === 'stdio') {
    assert.equal(wb[0]!.transport.command, '/usr/local/bin/node');
    assert.equal(wb[0]!.transport.env?.MAIL_USER, 'demo@163.com');
  }

  const openclawJson = `{
    "mcp": {
      "servers": {
        "Linear": {
          "baseUrl": "https://mcp.linear.app/mcp",
          "headers": { "Authorization": "Bearer abc" }
        }
      }
    }
  }`;
  const oc = normalizeExternalMcpText(openclawJson, {
    source: 'openclaw',
    resolveCommand: mockResolve,
  });
  assert.equal(oc.length, 1);
  assert.equal(oc[0]!.name, 'linear');
  assert.equal(oc[0]!.valid, true);
  assert.equal(oc[0]!.transport.type, 'http');

  const codexToml = `
[mcp_servers.univer-workspace]
url = "https://space.univer.ai/mcp"

[mcp_servers.mail163]
command = "node"
args = ["/opt/163/dist/index.js"]
[mcp_servers.mail163.env]
MAIL_USER = "demo@163.com"
`;
  const cx = normalizeExternalMcpText(codexToml, {
    source: 'codex',
    resolveCommand: mockResolve,
  });
  assert.equal(cx.length, 2);
  assert.equal(cx[0]!.name, 'univer-workspace');
  assert.equal(cx[0]!.transport.type, 'http');
  assert.equal(cx[1]!.name, 'mail163');
  assert.equal(cx[1]!.transport.type, 'stdio');
  if (cx[1]!.transport.type === 'stdio') {
    assert.equal(cx[1]!.transport.env?.MAIL_USER, 'demo@163.com');
  }
});

test('discoverExternalClientMcps scans workspace .mcp.json and mcporter.json read-only', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-mcp-discover-'));
  try {
    await writeFile(
      join(dir, '.mcp.json'),
      JSON.stringify({ mcpServers: { openwiki: { command: 'openwiki', args: ['mcp'] } } }),
      'utf8',
    );
    await mkdir(join(dir, 'config'), { recursive: true });
    await writeFile(
      join(dir, 'config', 'mcporter.json'),
      JSON.stringify({
        mcpServers: { linear: { baseUrl: 'https://mcp.linear.app/mcp' } },
      }),
      'utf8',
    );

    const found = await discoverExternalClientMcps(dir, {
      homeDir: join(dir, 'empty-home'),
      appDataDir: join(dir, 'empty-appdata'),
      resolveCommand: mockResolve,
    });
    assert.equal(found.length, 2);
    assert.deepEqual(
      found.map((f) => f.source),
      ['project', 'mcporter'],
    );
    assert.equal(found[0]!.items[0]!.valid, true);
    assert.equal(found[1]!.items[0]!.valid, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('normalizeExternalMcpText handles single-quoted JSON5 strings, TOML commas/apostrophe comments, and malformed JSON', () => {
  const json5Snippet = `{
    "mcpServers": {
      "quoted": {
        "command": 'node',
        "description": 'demo "quoted" server',
        "args": ['/opt/a.js'],
      }
    }
  }`;
  const q = normalizeExternalMcpText(json5Snippet, { resolveCommand: mockResolve });
  assert.equal(q.length, 1);
  assert.equal(q[0]!.description, 'demo "quoted" server');
  assert.equal(q[0]!.valid, true);

  const tomlEdge = `
[mcp_servers.edge] # user's server comment
command = "node"
args = ["/opt/a.js"]
env = { SCOPES = "read,write", TOKEN = "abc" }
`;
  const te = normalizeExternalMcpText(tomlEdge, { source: 'codex', resolveCommand: mockResolve });
  assert.equal(te.length, 1);
  assert.equal(te[0]!.transport.type, 'stdio');
  if (te[0]!.transport.type === 'stdio') {
    assert.equal(te[0]!.transport.env?.SCOPES, 'read,write');
    assert.equal(te[0]!.transport.env?.TOKEN, 'abc');
  }

  assert.throws(
    () => normalizeExternalMcpText('{ invalid json'),
    (err: unknown) =>
      err instanceof Error &&
      'code' in err &&
      (err as { code?: string; status?: number }).code === 'INVALID_INPUT' &&
      (err as { status?: number }).status === 400,
  );
});

test('mcpParseResponseSchema accepts invalid candidates with warnings for UI review', () => {
  const items = normalizeExternalMcpText(
    JSON.stringify({
      mcpServers: {
        unresolved: { command: 'npx', args: ['-y', 'demo-mcp'] },
        insecure: { url: 'http://example.com/mcp' },
      },
    }),
    { resolveCommand: () => null },
  );
  assert.equal(items.length, 2);
  assert.equal(items[0]?.valid, false);
  assert.equal(items[1]?.valid, false);
  const parsed = mcpParseResponseSchema.parse({ items });
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0]?.valid, false);
  assert.equal(parsed.items[1]?.valid, false);
});
