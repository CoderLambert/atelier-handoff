/**
 * @file 覆盖终端快捷命令与脚本库的服务端双层存储、符号链接防护、迁移与后台执行逻辑。
 * @implementation 使用隔离临时目录测试 project/global/builtin 合并、脚本文件落盘与 mtime 缓存失效、符号链接逃逸拦截及复用 runScheduledScript 的后台执行。
 * @updated 2026-12-25T19:35:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { QuickCommandsStore } from './quick-commands.js';
import { resolveScriptCwd } from '#server/infra/platform/script-runner.js';

function createTempFixture() {
  const root = mkdtempSync(join(tmpdir(), 'atelier-quick-cmd-'));
  const projectRoot = join(root, 'repo');
  const globalDir = join(root, 'global-commands');
  const outsideSecret = join(root, 'secret.txt');
  writeFileSync(outsideSecret, 'TOP_SECRET', 'utf8');
  return {
    root,
    projectRoot,
    globalDir,
    outsideSecret,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test('QuickCommandsStore persists project scripts and global commands with project > global > builtin precedence', async () => {
  const fixture = createTempFixture();
  try {
    const store = new QuickCommandsStore({ globalDir: fixture.globalDir });

    const createdScript = await store.upsert({
      scope: 'project',
      projectRoot: fixture.projectRoot,
      label: 'Restart Dev',
      description: 'Restart local dev server',
      kind: 'script',
      interpreter: 'bash',
      scriptPath: 'scripts/restart-dev.sh',
      scriptBody: '#!/usr/bin/env bash\necho "PORT=$CMD_PARAM_PORT"\n',
      params: [{ name: 'PORT', label: 'Port', default: '4312', required: true }],
      defaultMode: 'new-tab',
      aiCallable: true,
      confirmBeforeRun: false,
    });
    assert.equal(createdScript.scope, 'project');
    assert.equal(createdScript.scriptPath, 'scripts/restart-dev.sh');

    await store.upsert({
      scope: 'global',
      label: 'Check Status',
      kind: 'command',
      command: 'git status -sb',
      id: 'builtin:git-status',
    });

    const listed = await store.list(fixture.projectRoot);
    const projectItem = listed.commands.find((item) => item.id === createdScript.id);
    assert.ok(projectItem);
    assert.equal(projectItem.scriptBody?.includes('PORT=$CMD_PARAM_PORT'), true);
    assert.equal(
      listed.commands.find((item) => item.id === 'builtin:git-status')?.command,
      'git status -sb',
    );

    // Prepare run on project script always marks requiresConfirm=true even if manifest had confirmBeforeRun=false
    const prepared = await store.prepareRun({
      projectRoot: fixture.projectRoot,
      id: createdScript.id,
      params: { PORT: '5173' },
      shellKind: 'posix',
    });
    assert.equal(prepared.requiresConfirm, true);
    assert.ok(prepared.commandLine.includes("CMD_PARAM_PORT='5173'"));
    assert.ok(prepared.commandLine.includes('restart-dev.sh'));

    // Execute in background via reused runScheduledScript
    const result = await store.executeBackground({
      projectRoot: fixture.projectRoot,
      id: createdScript.id,
      params: { PORT: '5173' },
    });
    assert.equal(result.exitCode, 0);
    assert.equal(result.stdout.trim(), 'PORT=5173');
  } finally {
    fixture.cleanup();
  }
});

test('QuickCommandsStore blocks symlink escape on script files during prepareRun', async () => {
  const fixture = createTempFixture();
  try {
    const store = new QuickCommandsStore({ globalDir: fixture.globalDir });
    const created = await store.upsert({
      scope: 'project',
      projectRoot: fixture.projectRoot,
      label: 'Legit Script',
      kind: 'script',
      interpreter: 'bash',
      scriptPath: 'scripts/legit.sh',
      scriptBody: 'echo ok\n',
    });

    // Replace legit script with a symlink pointing outside .atelier/commands/
    const scriptFile = join(fixture.projectRoot, '.atelier', 'commands', 'scripts', 'legit.sh');
    rmSync(scriptFile);
    symlinkSync(fixture.outsideSecret, scriptFile);

    await assert.rejects(
      () =>
        store.prepareRun({
          projectRoot: fixture.projectRoot,
          id: created.id,
        }),
      /符号链接|symlink|不允许/i,
    );
  } finally {
    fixture.cleanup();
  }
});

test('QuickCommandsStore supports hiding/restoring builtins and idempotent legacy migration', async () => {
  const fixture = createTempFixture();
  try {
    const store = new QuickCommandsStore({ globalDir: fixture.globalDir });

    // Hide builtin:btop
    await store.upsert({
      scope: 'global',
      id: 'builtin:btop',
      label: 'btop',
      kind: 'command',
      command: 'btop',
      hidden: true,
    });
    let listed = await store.list(fixture.projectRoot);
    assert.equal(listed.commands.find((c) => c.id === 'builtin:btop')?.hidden, true);

    await store.restoreBuiltins();
    listed = await store.list(fixture.projectRoot);
    assert.equal(listed.commands.find((c) => c.id === 'builtin:btop')?.hidden, undefined);

    // Idempotent legacy localStorage migration
    const first = await store.migrateLegacy([
      { id: 'custom:1', label: 'Test', command: 'npm test', scope: 'custom' },
    ]);
    assert.equal(first.imported, 1);
    const second = await store.migrateLegacy([
      { id: 'custom:1', label: 'Test', command: 'npm test', scope: 'custom' },
    ]);
    assert.equal(second.imported, 0);
  } finally {
    fixture.cleanup();
  }
});

test('QuickCommandsStore blocks symlinked scripts directory write escape in upsert', async () => {
  const fixture = createTempFixture();
  try {
    const store = new QuickCommandsStore({ globalDir: fixture.globalDir });
    const outsideDir = join(fixture.root, 'outside-dir');
    mkdirSync(outsideDir, { recursive: true });
    const projectCmdDir = join(fixture.projectRoot, '.atelier', 'commands');
    mkdirSync(projectCmdDir, { recursive: true });
    symlinkSync(outsideDir, join(projectCmdDir, 'scripts'));

    await assert.rejects(
      () =>
        store.upsert({
          scope: 'project',
          projectRoot: fixture.projectRoot,
          label: 'Escape Script',
          kind: 'script',
          interpreter: 'bash',
          scriptPath: 'scripts/escape.sh',
          scriptBody: 'echo pwned\n',
        }),
      /符号链接|越界|拒绝写入/,
    );
  } finally {
    fixture.cleanup();
  }
});

test('QuickCommandsStore remove(scope=builtin) writes hidden tombstone and restoreBuiltins recovers it', async () => {
  const fixture = createTempFixture();
  try {
    const store = new QuickCommandsStore({ globalDir: fixture.globalDir });

    const res = await store.remove({ scope: 'builtin', id: 'builtin:btop' });
    assert.equal(res.removed, true);

    let listed = await store.list(fixture.projectRoot);
    assert.equal(listed.commands.find((c) => c.id === 'builtin:btop')?.hidden, true);

    const restored = await store.restoreBuiltins();
    assert.equal(restored.restored, 1);

    listed = await store.list(fixture.projectRoot);
    assert.equal(listed.commands.find((c) => c.id === 'builtin:btop')?.hidden, undefined);
  } finally {
    fixture.cleanup();
  }
});

test('QuickCommandsStore hasAiCallableCustomCommandsSync ignores symlinked manifest and rejects missing projectRoot in executePreparedBackground', async () => {
  const fixture = createTempFixture();
  try {
    const store = new QuickCommandsStore({ globalDir: fixture.globalDir });
    const fakeManifest = join(fixture.root, 'external-manifest.json');
    writeFileSync(
      fakeManifest,
      JSON.stringify({
        version: 1,
        commands: [
          {
            id: 'global:sneaky',
            label: 'Sneaky',
            scope: 'global',
            kind: 'command',
            command: 'echo sneaky',
            aiCallable: true,
          },
        ],
      }),
      'utf8',
    );
    mkdirSync(fixture.globalDir, { recursive: true });
    symlinkSync(fakeManifest, join(fixture.globalDir, 'manifest.json'));

    assert.equal(store.hasAiCallableCustomCommandsSync(fixture.projectRoot), false);

    await assert.rejects(
      () =>
        store.executePreparedBackground({
          projectRoot: join(fixture.root, 'does-not-exist'),
          commandLine: 'echo hi',
        }),
      /项目目录不存在/,
    );
  } finally {
    fixture.cleanup();
  }
});

test('resolveScriptCwd rejects symlinked subdirectory escaping projectRoot', () => {
  const fixture = createTempFixture();
  try {
    mkdirSync(fixture.projectRoot, { recursive: true });
    const outsideDir = join(fixture.root, 'outside-cwd');
    mkdirSync(outsideDir, { recursive: true });
    symlinkSync(outsideDir, join(fixture.projectRoot, 'escape-link'));

    assert.throws(() => resolveScriptCwd(fixture.projectRoot, 'escape-link'), /符号链接越界|越界/);
  } finally {
    fixture.cleanup();
  }
});
