/**
 * @file 验证本机探测、配置隔离和启停持久化。
 * @implementation 验证显式扩展信任、本机配置隔离、旧偏好升级、按引擎启停及未配对限制。
 * @updated 2027-01-01T20:25:00+08:00
 */
import { trustedProject } from '#server/runtime/interop/trusted-project.js';
import assert from 'node:assert/strict';
import {
  chmodSync,
  renameSync,
  symlinkSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
} from 'node:fs';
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
    assert.ok(args.includes('openai_base_url=""'));
    assert.ok(args.includes('mcp_servers.project_tool.enabled=false'));
    assert.ok(args.includes('mcp_servers.project_tool.command="/usr/bin/false"'));
    assert.ok(args.includes('mcp_servers.remote.enabled=false'));
    assert.ok(args.includes('mcp_servers.remote.url="http://127.0.0.1:1/"'));
    assert.ok(args.includes('mcp_servers.private-tool.enabled=false'));
    assert.ok(!args.join(' ').includes('private-value'));
    assert.equal(readFileSync(file, 'utf8'), original);
    for (const prefix of ['', '[profiles.dev]\n']) {
      writeFileSync(file, prefix + 'openai_base_url="https://invalid.test"');
      assert.ok(personalOverrides(home).includes('openai_base_url=""'));
    }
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

test(
  'legacy preferences keep newly discovered CLIs off, independent and paired only',
  { skip: process.platform !== 'linux' || process.arch !== 'x64' },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'atelier-registry-'));
    const old = { ...process.env };
    t.after(() => {
      process.env = old;
      rmSync(root, { force: true, recursive: true });
    });
    process.env.HOME = root;
    process.env.ATELIER_PI_BIN = join(root, 'missing-pi');
    process.env.ATELIER_OPENCODE_BIN = process.execPath;
    writeFileSync(join(root, 'local-engines.json'), JSON.stringify({ codex: false, acp: false }));
    const signal = new AbortController().signal;
    const app = createInteropRuntime(true, root);
    try {
      const state = await app.local(signal);
      assert.deepEqual(
        state.engines.map((e) => [e.engine, e.enabled]),
        [
          ['codex', false],
          ['acp', false],
          ['opencode', false],
          ['pi', false],
        ],
      );
      assert.equal(state.engines.find((e) => e.engine === 'opencode')?.installed, true);
      assert.notEqual(app.profileFor('opencode'), app.profileFor('pi'));
      await assert.rejects(app.local(signal, { engine: 'opencode', action: 'login' }));
      await app.local(signal, { engine: 'pi', action: 'enable' });
      assert.equal((await app.inspectText('pi', signal, false)).reason, 'unsupported_scope');
    } finally {
      await app.close();
    }
    const next = createInteropRuntime(true, root);
    const web = createInteropRuntime(false, root);
    try {
      assert.equal((await next.inspectText('pi', signal, true)).reason, 'missing_cli');
      assert.equal((await next.inspectText('opencode', signal, true)).reason, 'disabled');
      assert.equal(web.factories.pi, undefined);
      assert.equal(web.factories.opencode, undefined);
      await assert.rejects(web.local(signal, { engine: 'pi', action: 'enable' }));
    } finally {
      await next.close();
      await web.close();
    }
  },
);

test('operator extension trust excludes personal profiles, aliases and replaced directory identities', () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-trust-'));
  try {
    const user = join(root, 'user'),
      project = join(root, 'project'),
      profile = join(root, 'profile'),
      alias = join(root, 'alias');
    for (const dir of [user, project, profile, join(user, '.codex'), join(project, 'child')])
      mkdirSync(dir, { mode: 0o700 });
    symlinkSync(profile, alias);
    assert.throws(() => trustedProject(join(user, '.codex'), profile, user));
    const other = join(user, 'personal');
    const initial = trustedProject(project, profile, user, other);
    symlinkSync(profile, other);
    assert.equal(initial.valid(project), false);
    symlinkSync(join(user, '.codex'), join(project, '.codex'));
    assert.throws(() => trustedProject(project, profile, user));
    rmSync(join(project, '.codex'));
    const trust = trustedProject(project, profile, user);
    assert.equal(trust.valid(project), true);
    assert.equal(trust.valid(join(project, 'child')), false);
    for (const path of [user, project, join(project, 'child'), join(user, '.codex'), alias])
      assert.throws(() => trustedProject(project, path, user));
    assert.throws(() => trustedProject(project, profile, user, alias));
    chmodSync(profile, 0o777);
    assert.equal(trust.valid(project), false);
    chmodSync(profile, 0o700);
    renameSync(project, join(root, 'prior'));
    mkdirSync(project, { mode: 0o700 });
    assert.equal(trust.valid(project), false);
    assert.notEqual(trustedProject(project, profile, user).key, trust.key);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
