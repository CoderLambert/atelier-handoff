/**
 * @file 验证服务端 SnippetService 四源合并、防 Symlink 逃逸、乐观并发锁、VS Code 导入导出与外部插件片段包安装期校验。
 * @implementation 使用隔离临时目录验证真实落盘权限与原子写入，避免污染宿主数据目录。
 * @updated 2026-12-30T15:38:00+08:00
 */
import assert from 'node:assert/strict';
import fs, { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os, { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { test } from 'node:test';
import { snippetsUpdatedEventSchema } from '#shared/editor-extensions/index.js';
import {
  createSnippetService,
  loadInstalledPluginSnippetPacks,
  type SnippetUpdatedEvent,
} from '#server/modules/editor-extensions/index.js';
import {
  parseAndValidatePluginManifest,
  validatePluginSnippetPackFiles,
} from '#server/modules/plugins/external/package-validator.js';

async function withTempDirs(
  fn: (dirs: { readonly dataDir: string; readonly projectDir: string }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-snippet-svc-'));
  const dataDir = join(root, 'data');
  const projectDir = join(root, 'project');
  await mkdir(dataDir, { recursive: true });
  await mkdir(projectDir, { recursive: true });
  try {
    await fn({ dataDir, projectDir });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('SnippetService merges Project > User > Plugin > Builtin layers with overridesId and disabled suppression', async () => {
  await withTempDirs(async ({ dataDir, projectDir }) => {
    const events: SnippetUpdatedEvent[] = [];
    const service = createSnippetService({
      dataDir,
      resolveProjectRoot: (id) => (id === 'proj-1' ? projectDir : null),
      broadcast: (ev) => events.push(ev),
    });

    // Builtin packs are present out of the box
    const initialList = await service.listPacks('proj-1');
    assert.ok(initialList.packs.some((p) => p.layer === 'builtin' && p.id === 'react-snippets'));
    assert.ok(initialList.packs.some((p) => p.layer === 'builtin' && p.id === 'nginx-snippets'));

    // User layer overrides builtin react.useState and disables react.useMemo
    const userSaved = await service.upsertPack({
      scope: 'user',
      expectedSha256: null,
      pack: {
        schemaVersion: 2,
        id: 'user-react',
        name: 'User React Overrides',
        languages: ['typescriptreact'],
        enabled: true,
        snippets: [
          {
            id: 'user.usestate',
            overridesId: 'react.use-state',
            prefix: 'usestate',
            detail: 'Custom User useState',
            body: 'const [${1:val}, set${1/(.*)/${1:/capitalize}/}] = useState(${2:null});',
          },
          {
            id: 'user.disable-usememo',
            overridesId: 'react.use-memo',
            disabled: true,
            prefix: 'usememo',
            body: 'disabled',
          },
        ],
      },
    });
    assert.equal(userSaved.layer, 'user');
    assert.equal(events.length, 1);
    assert.equal(events[0]?.layer, 'user');
    assert.equal(events[0]?.packId, 'user-react');

    // Project layer overrides user.usestate again (Project > User)
    await service.upsertPack({
      scope: 'project',
      projectId: 'proj-1',
      expectedSha256: null,
      pack: {
        schemaVersion: 2,
        id: 'team-react',
        name: 'Team React',
        languages: ['typescriptreact'],
        enabled: true,
        snippets: [
          {
            id: 'team.usestate',
            overridesId: 'user.usestate',
            prefix: 'usestate',
            detail: 'Project Team useState',
            body: 'const [${1:state}, setState] = useState(${2:undefined});',
          },
        ],
      },
    });

    const resolved = await service.resolveForLanguage('typescriptreact', 'proj-1');
    const allSnippets = resolved.packs.flatMap((p) => p.snippets ?? []);
    const useStateItems = allSnippets.filter(
      (s) => s.prefix === 'usestate' || (Array.isArray(s.prefix) && s.prefix.includes('usestate')),
    );
    assert.equal(useStateItems.length, 1);
    assert.equal(useStateItems[0]?.detail, 'Project Team useState');

    // Disabled builtin react.useMemo is completely suppressed
    const hasUseMemo = allSnippets.some((s) => s.id === 'react.use-memo');
    assert.equal(hasUseMemo, false);
  });
});

test('SnippetService enforces expectedSha256 optimistic concurrency lock (409 Conflict)', async () => {
  await withTempDirs(async ({ dataDir, projectDir }) => {
    const service = createSnippetService({
      dataDir,
      resolveProjectRoot: () => projectDir,
    });

    const created = await service.upsertPack({
      scope: 'user',
      expectedSha256: null,
      pack: {
        schemaVersion: 2,
        id: 'my-pack',
        name: 'My Pack',
        languages: ['typescript'],
        enabled: true,
        snippets: [{ id: 'my.s1', prefix: 's1', body: 'const a = 1;' }],
      },
    });

    // Stale expectedSha256=null on existing file -> 409
    await assert.rejects(
      () =>
        service.upsertPack({
          scope: 'user',
          expectedSha256: null,
          pack: {
            ...created.pack,
            name: 'Duplicate Create',
          },
        }),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        (err as { status: number }).status === 409,
    );

    // Matching sha256 succeeds
    const updated = await service.upsertPack({
      scope: 'user',
      expectedSha256: created.sha256,
      pack: {
        ...created.pack,
        name: 'My Pack v2',
      },
    });
    assert.notEqual(updated.sha256, created.sha256);

    // Delete with stale sha256 -> 409
    await assert.rejects(
      () =>
        service.deletePack({
          scope: 'user',
          packId: 'my-pack',
          expectedSha256: created.sha256,
        }),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        (err as { status: number }).status === 409,
    );

    // Delete with current sha256 succeeds
    const del = await service.deletePack({
      scope: 'user',
      packId: 'my-pack',
      expectedSha256: updated.sha256,
    });
    assert.equal(del.deleted, true);
  });
});

test('SnippetService rejects ancestor symlink directory escape and symlink target files with 403 PATH_DENIED', async () => {
  await withTempDirs(async ({ dataDir, projectDir }) => {
    const outsideDir = await mkdtemp(join(tmpdir(), 'atelier-outside-'));
    try {
      // Symlink .atelier inside projectDir -> outsideDir
      await symlink(outsideDir, join(projectDir, '.atelier'));

      const service = createSnippetService({
        dataDir,
        resolveProjectRoot: () => projectDir,
      });

      await assert.rejects(
        () =>
          service.upsertPack({
            scope: 'project',
            projectId: 'proj-1',
            pack: {
              schemaVersion: 2,
              id: 'evil',
              name: 'Evil',
              languages: ['typescript'],
              enabled: true,
              snippets: [{ id: 'e1', prefix: 'e1', body: 'x' }],
            },
          }),
        (err: unknown) =>
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code: string }).code === 'PATH_DENIED',
      );

      // Symlink target file inside user snippets dir
      const userSnippetsDir = join(dataDir, 'editor-extensions', 'snippets');
      await mkdir(userSnippetsDir, { recursive: true });
      const outsideFile = join(outsideDir, 'secret.json');
      await writeFile(outsideFile, '{}', 'utf8');
      await symlink(outsideFile, join(userSnippetsDir, 'sym-pack.json'));

      await assert.rejects(
        () =>
          service.upsertPack({
            scope: 'user',
            pack: {
              schemaVersion: 2,
              id: 'sym-pack',
              name: 'Sym Pack',
              languages: ['typescript'],
              enabled: true,
              snippets: [{ id: 's1', prefix: 's1', body: 'x' }],
            },
          }),
        (err: unknown) =>
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code: string }).code === 'PATH_DENIED',
      );
    } finally {
      await rm(outsideDir, { recursive: true, force: true });
    }
  });
});

test('SnippetService imports and exports VS Code .code-snippets JSONC cleanly', async () => {
  await withTempDirs(async ({ dataDir, projectDir }) => {
    const service = createSnippetService({
      dataDir,
      resolveProjectRoot: () => projectDir,
    });

    const jsonc = `{
      // Team snippet
      "Log Value": {
        "prefix": ["clgv", "logv"],
        "body": ["console.log('$1:', $1);"],
        "description": "Structured console log",
      },
    }`;

    const imported = await service.importVscode({
      scope: 'user',
      packId: 'vscode-team',
      packName: 'VS Code Team',
      languages: ['typescript'],
      jsonc,
    });
    assert.equal(imported.pack.snippets.length, 1);

    const exported = await service.exportVscode('user', 'vscode-team');
    assert.equal(exported.filename, 'vscode-team.code-snippets');
    assert.match(exported.content, /console\.log/);
  });
});

test('External plugin install-time validator verifies ./snippets/*.json existence and Schema v2', () => {
  const manifestObj = {
    apiVersion: 1,
    id: 'team.ngx-snippets',
    name: 'Team Nginx Snippets',
    version: '1.0.0',
    description: 'External snippet pack plugin',
    trustLevel: 'sandboxed',
    uiEntry: 'ui.js',
    permissions: [],
    contributes: {
      editorExtensions: [
        {
          id: 'ngx',
          kind: 'snippet-pack',
          name: 'Nginx Pack',
          languages: ['nginx'],
          path: './snippets/nginx.json',
        },
      ],
    },
  };

  // Missing snippet file in package -> rejected
  assert.throws(
    () => parseAndValidatePluginManifest(JSON.stringify(manifestObj), new Set(['ui.js'])),
    (err: unknown) =>
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code: string }).code === 'PLUGIN_MANIFEST_MISSING_ENTRY',
  );

  // Present file -> manifest passes, then file content validation runs
  const manifest = parseAndValidatePluginManifest(
    JSON.stringify(manifestObj),
    new Set(['ui.js', 'snippets/nginx.json']),
  );

  const validPack = {
    schemaVersion: 2,
    id: 'ngx',
    name: 'Nginx Pack',
    languages: ['nginx'],
    enabled: true,
    snippets: [{ id: 'ngx.ping', prefix: 'ngxping', body: 'return 200 "ok";' }],
  };
  assert.doesNotThrow(() =>
    validatePluginSnippetPackFiles(manifest, [
      { path: 'ui.js', bytes: Buffer.from('') },
      {
        path: 'snippets/nginx.json',
        bytes: Buffer.from(JSON.stringify(validPack), 'utf8'),
      },
    ]),
  );

  // Invalid Schema v2 content -> rejected
  assert.throws(
    () =>
      validatePluginSnippetPackFiles(manifest, [
        { path: 'ui.js', bytes: Buffer.from('') },
        {
          path: 'snippets/nginx.json',
          bytes: Buffer.from('{"schemaVersion": 99}', 'utf8'),
        },
      ]),
    (err: unknown) =>
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code: string }).code === 'PLUGIN_SNIPPET_PACK_INVALID',
  );
});

test('SnippetService broadcast payload strictly matches snippetsUpdatedEventSchema and loads plugin layer packs', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'atelier-snippet-sse-'));
  try {
    const pluginDir = path.join(tmpDir, 'plugins', 'external', 'demo-plugin');
    await fs.mkdir(path.join(pluginDir, 'snippets'), { recursive: true });
    await fs.writeFile(
      path.join(pluginDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'demo.snippets',
        contributes: {
          editorExtensions: [
            {
              kind: 'snippet-pack',
              id: 'demo-pack',
              name: 'Demo Plugin Pack',
              languages: ['python'],
              path: './snippets/demo.json',
            },
          ],
        },
      }),
      'utf8',
    );
    await fs.writeFile(
      path.join(pluginDir, 'snippets', 'demo.json'),
      JSON.stringify({
        schemaVersion: 2,
        id: 'demo-pack',
        name: 'Demo Plugin Pack',
        languages: ['python'],
        enabled: true,
        snippets: [
          {
            id: 'demo.hello',
            prefix: 'dhello',
            detail: 'Demo hello',
            body: ['print("hello")'],
          },
        ],
      }),
      'utf8',
    );

    const events: unknown[] = [];
    const service = createSnippetService({
      dataDir: tmpDir,
      resolveProjectRoot: () => null,
      listPluginSnippetPacks: () => loadInstalledPluginSnippetPacks(tmpDir),
      broadcast: (ev) => events.push(ev),
    });

    const listed = await service.listPacks(null);
    assert.ok(listed.packs.some((p) => p.layer === 'plugin' && p.id === 'demo-pack'));

    await service.upsertPack({
      scope: 'user',
      expectedSha256: null,
      pack: {
        schemaVersion: 2,
        id: 'sse-test',
        name: 'SSE Test',
        languages: ['python'],
        enabled: true,
        snippets: [{ id: 'sse.one', prefix: 's1', detail: 's1', body: ['pass'] }],
      },
    });
    assert.equal(events.length, 1);
    const parsed = snippetsUpdatedEventSchema.safeParse(events[0]);
    assert.equal(parsed.success, true, `SSE payload mismatch: ${JSON.stringify(events[0])}`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('SnippetService caches loadAllPacks across listPacks/getPack, supports includeFirstDetail, and invalidates on write', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'snippet-svc-cache-'));
  try {
    let pluginScanCount = 0;
    const service = createSnippetService({
      dataDir: tmpDir,
      resolveProjectRoot: () => null,
      listPluginSnippetPacks: async () => {
        pluginScanCount += 1;
        return [];
      },
    });

    const firstList = await service.listPacks(null, { includeFirstDetail: true });
    assert.equal(pluginScanCount, 1);
    assert.ok(firstList.initialDetail, 'includeFirstDetail should bundle initial pack detail');
    assert.equal(firstList.initialDetail?.pack.id, firstList.packs[0]?.id);

    // Subsequent getPack should hit memory cache without rescanning plugins
    const detail = await service.getPack(firstList.packs[0]!.layer, firstList.packs[0]!.id, null);
    assert.equal(pluginScanCount, 1);
    assert.equal(detail.sha256, firstList.initialDetail?.sha256);

    // Upserting invalidates cache so next read rescans
    await service.upsertPack({
      scope: 'user',
      expectedSha256: null,
      pack: {
        schemaVersion: 2,
        id: 'cache-test',
        name: 'Cache Test',
        languages: ['typescript'],
        enabled: true,
        snippets: [{ id: 'c.one', prefix: 'c1', detail: 'c1', body: 'const x = 1;' }],
      },
    });
    assert.equal(pluginScanCount, 2);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
