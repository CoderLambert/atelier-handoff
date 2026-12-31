/**
 * @file 验证外部插件 MCP 工具的安装命名约束与存量冲突诊断。
 * @implementation 区分安装与读取路径，核对同包、跨包和宿主保留名碰撞的来源、可见性与顺序无关性。
 * @updated 2027-01-01T01:51:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '#shared/errors.js';
import { analyzePluginToolConflicts } from '#server/modules/plugins/index.js';
import { externalPluginManifestSchema } from '#shared/plugins/index.js';
import { parseAndValidatePluginManifest } from '#server/modules/plugins/external/package-validator.js';

const files = new Set(['ui/index.html', 'server/index.mjs']);

function manifest(id: string, storage: string[], worker: string[]) {
  return {
    id,
    name: id,
    description: 'Fixture for plugin MCP tools',
    version: '1.0.0',
    apiVersion: 1,
    permissions: ['storage', 'backend-worker', 'mcp-tools'],
    serverEntry: 'server/index.mjs',
    contributes: {
      storageTools: storage.map((name) => ({
        name,
        description: 'List project items',
        operations: ['list'],
        collection: 'items',
      })),
      workerTools: worker.map((name) => ({
        name,
        method: 'items.read',
        description: 'Read project items',
        access: 'read',
      })),
    },
  };
}

function expectRejected(raw: ReturnType<typeof manifest>, name: string) {
  assert.throws(
    () => parseAndValidatePluginManifest(JSON.stringify(raw), files),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === 'PLUGIN_MANIFEST_INVALID' &&
      error.message.includes(name),
  );
}

test('new packages reject cross-kind and same-kind duplicates while stored records remain readable', () => {
  for (const raw of [
    manifest(
      'acme.memory',
      ['memory_remember'],
      ['memory_remember', 'memory_recall', 'memory_list', 'memory_forget'],
    ),
    manifest('acme.memory', ['memory_remember', 'memory_remember'], []),
    manifest('acme.memory', [], ['memory_remember', 'memory_remember']),
  ]) {
    assert.equal(externalPluginManifestSchema.parse(raw).id, raw.id);
    expectRejected(raw, 'memory_remember');
  }
});

test('new packages reject host-owned names without banning ordinary similarly named tools', () => {
  for (const name of [
    'mcp_discover',
    'mcp__atelier__read',
    'external_0_1_repo_list',
    'skill_tool_0_list',
    'open_workbench_panel',
  ]) {
    expectRejected(manifest('acme.memory', [name], []), name);
  }
  const raw = manifest(
    'acme.memory',
    ['external_data', 'mcp_usage'],
    ['skill_tool_lookup', 'memory_remember'],
  );
  assert.deepEqual(
    parseAndValidatePluginManifest(JSON.stringify(raw), files),
    externalPluginManifestSchema.parse(raw),
  );
});

const visible = { reservedNames: new Set<string>(), isVisible: () => true };

test('legacy storage and worker collision identifies both declaration paths, without rewriting the manifest', () => {
  const plugin = externalPluginManifestSchema.parse(
    manifest(
      'acme.memory',
      ['memory_remember'],
      ['memory_remember', 'memory_recall', 'memory_list', 'memory_forget'],
    ),
  );
  const before = structuredClone(plugin);
  assert.deepEqual(analyzePluginToolConflicts([plugin], visible), [
    {
      kind: 'duplicate',
      localName: 'memory_remember',
      sources: [
        { ownerId: 'acme.memory', sourceKind: 'plugin-storage', index: 0 },
        { ownerId: 'acme.memory', sourceKind: 'plugin-worker', index: 0 },
      ],
    },
  ]);
  assert.deepEqual(plugin, before);
});

test('analyzing eight tools across two plugins reports four ambiguous names regardless of installation order', () => {
  const names = ['memory_remember', 'memory_recall', 'memory_list', 'memory_forget'];
  const a = externalPluginManifestSchema.parse(manifest('acme.first', [], names));
  const b = externalPluginManifestSchema.parse(manifest('acme.second', [], names));
  const conflicts = analyzePluginToolConflicts([a, b], visible);
  assert.deepEqual(conflicts, analyzePluginToolConflicts([b, a], visible));
  assert.deepEqual(
    conflicts.map((c) => c.localName),
    names.toSorted(),
  );
  for (const c of conflicts) {
    assert.equal(c.kind, 'ambiguous');
    assert.deepEqual(
      c.sources.map((s) => s.ownerId),
      [a.id, b.id],
    );
  }
  assert.deepEqual(
    analyzePluginToolConflicts([a, b], { ...visible, isVisible: (id) => id === a.id }),
    [],
  );
});

test('reserved names keep the host identity and hide ungranted plugin details', () => {
  const a = externalPluginManifestSchema.parse(
    manifest('acme.first', ['ticket_create', 'ordinary_tool'], []),
  );
  const b = externalPluginManifestSchema.parse(manifest('acme.hidden', [], ['ticket_create']));
  const policy = {
    reservedNames: new Set(['ticket_create']),
    isVisible: (id: string) => id === a.id,
  };
  assert.deepEqual(analyzePluginToolConflicts([a, b], policy), [
    {
      kind: 'reserved',
      localName: 'ticket_create',
      sources: [{ ownerId: a.id, sourceKind: 'plugin-storage', index: 0 }],
    },
  ]);
  assert.deepEqual(analyzePluginToolConflicts([a, b], { ...policy, isVisible: () => false }), []);
});
