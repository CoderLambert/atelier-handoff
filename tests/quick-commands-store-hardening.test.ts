/**
 * @file 验证 QuickCommandsStore 并发写锁、原子落盘、校验前置、损坏清单告警及 HTTP 路由单次解码。
 * @implementation 覆盖并发 upsert/remove/migrateLegacy 串行化防丢更新、非法 schema 不落盘 0o755 脚本、writeManifest 无临时文件残留、readLayer 损坏清单 console.warn 以及 DELETE 路由不二次 decodeURIComponent。
 * @updated 2026-12-25T11:30:00-08:00
 */
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import test from 'node:test';
import { QuickCommandsStore } from '#server/modules/terminal/quick-commands.js';
import { createTerminalRoutes } from '#server/http/terminal/routes.js';

test('QuickCommandsStore serializes concurrent upsert and migrateLegacy writes per directory without lost updates', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-lock-'));
  const globalDir = join(root, 'global');
  const store = new QuickCommandsStore({ globalDir });

  try {
    await Promise.all([
      ...Array.from({ length: 8 }, (_, idx) =>
        store.upsert({
          scope: 'global',
          id: `global:cmd-${idx}`,
          label: `Cmd ${idx}`,
          kind: 'command',
          command: `echo ${idx}`,
        }),
      ),
      store.migrateLegacy([
        { id: 'global:legacy-1', label: 'Legacy 1', command: 'echo legacy-1' },
        { id: 'global:legacy-2', label: 'Legacy 2', command: 'echo legacy-2' },
      ]),
    ]);

    const listed = await store.list();
    const globalIds = listed.commands
      .filter((item) => item.scope === 'global')
      .map((item) => item.id)
      .sort();

    assert.deepEqual(globalIds, [
      'global:cmd-0',
      'global:cmd-1',
      'global:cmd-2',
      'global:cmd-3',
      'global:cmd-4',
      'global:cmd-5',
      'global:cmd-6',
      'global:cmd-7',
      'global:legacy-1',
      'global:legacy-2',
    ]);

    // Ensure atomic writeManifest left no stray .tmp files behind
    const files = readdirSync(globalDir);
    assert.equal(
      files.some((name) => name.includes('.tmp')),
      false,
      `Unexpected temp file left in ${globalDir}: ${files.join(', ')}`,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('QuickCommandsStore validates schema before writing 0o755 script files in upsert', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-schema-order-'));
  const globalDir = join(root, 'global');
  const store = new QuickCommandsStore({ globalDir });

  try {
    await assert.rejects(() =>
      store.upsert({
        scope: 'global',
        label: 'Invalid Cwd Script',
        kind: 'script',
        interpreter: 'bash',
        scriptPath: 'scripts/should-not-exist.sh',
        scriptBody: '#!/usr/bin/env bash\necho orphan\n',
        cwd: '../escape',
      }),
    );

    const scriptDiskPath = join(globalDir, 'scripts', 'should-not-exist.sh');
    assert.equal(
      existsSync(scriptDiskPath),
      false,
      'Script file must not be written to disk when schema validation fails',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('QuickCommandsStore logs structured console.warn when manifest.json is malformed or invalid', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-warn-'));
  const globalDir = join(root, 'global');
  mkdirSync(globalDir, { recursive: true });
  writeFileSync(join(globalDir, 'manifest.json'), '{not valid json', 'utf8');

  const store = new QuickCommandsStore({ globalDir });
  const warnings: unknown[][] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };

  try {
    const listed = await store.list();
    assert.equal(listed.commands.filter((item) => item.scope === 'global').length, 0);
    assert.ok(
      warnings.length >= 1,
      'Expected console.warn to be called when manifest.json fails to parse',
    );
  } finally {
    console.warn = origWarn;
    rmSync(root, { recursive: true, force: true });
  }
});

test('DELETE /api/terminals/quick-commands/:id does not double-decode percent-containing ids', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-route-decode-'));
  const globalDir = join(root, 'global');
  const store = new QuickCommandsStore({ globalDir });

  try {
    await store.upsert({
      scope: 'global',
      id: 'global:100%',
      label: 'Percent Cmd',
      kind: 'command',
      command: 'echo 100%',
    });

    const route = createTerminalRoutes(
      {
        capabilities: () => {
          throw new Error('unused');
        },
        list: () => {
          throw new Error('unused');
        },
        create: async () => {
          throw new Error('unused');
        },
        close: async () => {
          throw new Error('unused');
        },
        ticket: () => {
          throw new Error('unused');
        },
      },
      () => false,
      { quickCommands: store },
    );

    const req = new IncomingMessage(new Socket());
    const res = new ServerResponse(req);
    let responseBody = '';
    const origEnd = res.end.bind(res);
    res.end = ((chunk?: unknown) => {
      if (typeof chunk === 'string') responseBody += chunk;
      else if (Buffer.isBuffer(chunk)) responseBody += chunk.toString('utf8');
      return origEnd();
    }) as ServerResponse['end'];

    // Simulate request-handler.ts:116 which already decoded `%25` -> `%` once.
    const handled = await route({
      req,
      res,
      url: new URL(
        'http://127.0.0.1:4312/api/terminals/quick-commands/global%3A100%25?scope=global',
      ),
      parts: ['api', 'terminals', 'quick-commands', 'global:100%'],
      method: 'DELETE',
    });

    assert.equal(handled, true);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(responseBody), { removed: true });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('QuickCommandsStore.upsert writes script files atomically via temp file + rename (new inode)', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-atomic-'));
  try {
    const globalDir = join(root, 'global');
    const store = new QuickCommandsStore({ globalDir });
    const first = await store.upsert({
      scope: 'global',
      id: 'atomic-script',
      label: 'Atomic Script',
      kind: 'script',
      scriptPath: 'scripts/atomic-script.sh',
      scriptBody: '#!/usr/bin/env bash\necho v1\n',
    });
    const scriptFile = join(globalDir, 'scripts', 'atomic-script.sh');
    const inoBefore = statSync(scriptFile).ino;

    await store.upsert({
      scope: 'global',
      id: first.id,
      label: 'Atomic Script',
      kind: 'script',
      scriptPath: 'scripts/atomic-script.sh',
      scriptBody: '#!/usr/bin/env bash\necho v2\n',
    });
    const inoAfter = statSync(scriptFile).ino;
    assert.notEqual(
      inoAfter,
      inoBefore,
      'atomic temp+rename replacement must produce a fresh inode instead of in-place truncation',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('QuickCommandsStore invalidates cache consistently across symlinked and canonical project roots', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-cache-canon-'));
  try {
    const realProject = join(root, 'real-project');
    const linkProject = join(root, 'link-project');
    mkdirSync(realProject, { recursive: true });
    symlinkSync(realProject, linkProject);

    const globalDir = join(root, 'global');
    const store = new QuickCommandsStore({ globalDir });
    await store.upsert({
      scope: 'project',
      projectRoot: realProject,
      id: 'cache-cmd',
      label: 'Label A',
      command: 'echo a',
    });

    // Populate cache via symlinked path
    const before = await store.list(linkProject);
    assert.equal(before.commands.find((c) => c.id === 'cache-cmd')?.label, 'Label A');

    const manifestPath = join(realProject, '.atelier', 'commands', 'manifest.json');
    const origStat = statSync(manifestPath);
    // Mutate via canonical path with identical byte length ("Label B" vs "Label A", "echo b" vs "echo a") and same mtime tick
    await store.upsert({
      scope: 'project',
      projectRoot: realProject,
      id: 'cache-cmd',
      label: 'Label B',
      command: 'echo b',
    });
    utimesSync(manifestPath, origStat.atime, origStat.mtime);

    const after = await store.list(linkProject);
    assert.equal(after.commands.find((c) => c.id === 'cache-cmd')?.label, 'Label B');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
