/**
 * @file 验证本机探测、配置隔离和启停持久化。
 * @implementation 隔离用户目录和数据根，核对参数及原配置，拒绝从工作区选取 CLI。
 * @updated 2027-01-01T13:39:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { localActionSchema } from '#shared/sessions/interop/local.js';
import { personalOverrides } from '#server/infra/agent/codex/personal.js';
import { createInteropRuntime } from '#server/runtime/interop/service.js';

test('local discovery isolates personal MCP, preserves configuration and rejects arbitrary commands', () => {
  const home = mkdtempSync(join(tmpdir(), 'atelier-local-'));
  try {
    const file = join(home, 'config.toml');
    const original = '[mcp_servers.private-tool]\ncommand="private-value"\n';
    writeFileSync(file, original);
    const project = join(home, 'project');
    mkdirSync(join(project, '.codex'), { recursive: true });
    writeFileSync(
      join(project, '.codex', 'config.toml'),
      '[mcp_servers.project_tool]\ncommand="private-value"\n[mcp_servers.remote]\nurl="https://private-value.invalid/"',
    );
    const args = personalOverrides(home, project);
    assert.ok(args.includes('mcp_servers.project_tool.enabled=false'));
    assert.ok(args.includes('mcp_servers.project_tool.command="/usr/bin/false"'));
    assert.ok(args.includes('mcp_servers.remote.enabled=false'));
    assert.ok(args.includes('mcp_servers.remote.url="http://127.0.0.1:1/"'));
    assert.ok(args.includes('mcp_servers.private-tool.enabled=false'));
    assert.ok(!args.join(' ').includes('private-value'));
    assert.equal(readFileSync(file, 'utf8'), original);
    writeFileSync(file, '[mcp_servers.atelier]\ncommand="false"');
    assert.throws(() => personalOverrides(home), /mcp_conflict/);
    assert.equal(
      localActionSchema.safeParse({ engine: 'codex', action: 'login', executable: '/bin/sh' })
        .success,
      false,
    );
  } finally {
    rmSync(home, { force: true, recursive: true });
  }
});
test(
  'switch survives restart, paired runtime only',
  { skip: process.platform !== 'linux' || process.arch !== 'x64' },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'atelier-local-'));
    const old = { ...process.env };
    t.after(() => {
      process.env = old;
      rmSync(root, { force: true, recursive: true });
    });
    process.env.HOME = root;
    delete process.env.ATELIER_CODEX_HOME;
    delete process.env.ATELIER_CODEX_BIN;
    process.env.ATELIER_ACP_BIN = join(root, 'missing');
    process.env.ATELIER_ACP_HOME = root;
    mkdirSync(join(root, '.codex'));
    const signal = new AbortController().signal;
    const first = createInteropRuntime(true, root);
    assert.ok(first.factories.codex);
    const disabled = await first.local(signal, { engine: 'codex', action: 'disable' });
    assert.equal(disabled.engines[0]?.enabled, false);
    assert.equal(disabled.engines[0]?.source, 'automatic');
    await first.close();
    const next = createInteropRuntime(true, root);
    assert.equal((await next.inspect(root, signal, false, true)).reason, 'disabled');
    await assert.rejects(next.local(signal, { engine: 'codex', action: 'login' }));
    await next.close();
    const web = createInteropRuntime(false, root);
    assert.equal(web.factories.codex, undefined);
    await assert.rejects(web.local(signal, { engine: 'codex', action: 'enable' }));
    await web.close();
  },
);

test(
  'ACP directory failures do not block the settings page or prevent disabling ACP',
  { skip: process.platform !== 'linux' || process.arch !== 'x64' },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'atelier-local-'));
    const old = { ...process.env };
    t.after(() => {
      process.env = old;
      rmSync(root, { force: true, recursive: true });
    });
    process.env.HOME = root;
    delete process.env.ATELIER_ACP_HOME;
    delete process.env.ATELIER_ACP_BIN;
    process.env.ATELIER_CODEX_BIN = join(root, 'absent');
    process.env.ATELIER_CODEX_HOME = root;
    writeFileSync(join(root, 'copilot-home'), 'blocked');
    const signal = new AbortController().signal;
    const runtime = createInteropRuntime(true, root);
    t.after(() => runtime.close());
    const state = await runtime.local(signal, { engine: 'acp', action: 'enable' });
    assert.equal(
      state.engines[1]?.reason,
      state.engines[1]?.installed ? 'unsafe_profile' : 'missing_cli',
    );
    assert.equal(
      (await runtime.local(signal, { engine: 'acp', action: 'disable' })).engines[1]?.enabled,
      false,
    );
  },
);
