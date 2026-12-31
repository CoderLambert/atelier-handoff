/**
 * @file 验证示例插件与工作台工具的可达性审计。
 * @implementation 从真实检查入口获取逐项报告，核对读写裁剪、插件禁用和来源，不用总量替代身份。
 * @updated 2027-01-01T02:00:46+08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';

import { externalPluginManifestSchema } from '#shared/plugins/index.js';
import {
  readExampleManifests,
  observePluginTools,
} from '../../scripts/checks/agent-interop/plugin-snapshot.mjs';
import { auditPlugins } from '../../scripts/checks/agent-interop/plugin-audit.mjs';

const baseline = z
  .object({
    tools: z.array(
      z.object({ owner: z.string(), name: z.string(), kind: z.string(), readonly: z.boolean() }),
    ),
    sdk: z.record(z.string(), z.array(z.string())),
    actions: z.record(z.string(), z.string().nullable()),
  })
  .parse(
    JSON.parse(readFileSync(new URL('./fixtures/inventory/audited.json', import.meta.url), 'utf8')),
  );

test('each audited declaration retains its owner, read policy, permission filters and exposure', () => {
  const raw = execFileSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/checks/agent-interop/reachability.mts'],
    { encoding: 'utf8' },
  );
  const { tools, failures, actions, sdk, diagnostics, plugins } = z
    .object({
      plugins: z.array(z.string()),
      tools: z.array(
        z.object({
          owner: z.string(),
          kind: z.string(),
          name: z.string(),
          edit: z.literal(true),
          readonly: z.boolean(),
          disabled: z.literal(false),
          revoked: z.literal(false),
          missingBackendPermission: z.literal(false),
          uninstalled: z.literal(false),
          otherProject: z.literal(false),
          invocation: z.literal('unverified'),
        }),
      ),
      actions: z.array(
        z.object({ id: z.string(), name: z.string().nullable(), status: z.string() }),
      ),
      sdk: z.array(
        z.object({
          id: z.string(),
          projectScope: z.string(),
          requiredPermissions: z.array(z.string()),
          authorized: z.literal(true),
          deniedWithoutPermission: z.literal(true),
          invocation: z.literal('unverified'),
        }),
      ),
      diagnostics: z.array(z.object({ method: z.string(), status: z.string() })),
      failures: z.array(z.unknown()),
    })
    .parse(JSON.parse(raw));
  assert.deepEqual(failures, []);
  assert.ok(plugins.includes('community.notify-hub'));
  for (const { owner, name, kind, readonly } of baseline.tools) {
    const matching = tools.filter((t) => t.owner === owner && t.kind === kind && t.name === name);
    assert.deepEqual(
      matching.map((t) => t.readonly),
      [readonly],
      owner + '/' + kind + '/' + name,
    );
  }
  for (const [id, policy] of Object.entries(baseline.sdk)) {
    const capability = sdk.find((item) => item.id === id);
    assert.ok(capability, id);
    assert.deepEqual([capability.projectScope, ...capability.requiredPermissions], policy, id);
  }
  for (const [id, name] of Object.entries(baseline.actions)) {
    assert.deepEqual(
      actions.filter((a) => a.id === id),
      [{ id, name, status: name ? 'registered' : 'ui-only' }],
    );
  }
  for (const method of [
    'list',
    'getDefinition',
    'getReferences',
    'getHover',
    'getDocumentSymbols',
  ]) {
    assert.equal(
      diagnostics.find((d) => d.method === method)?.status,
      ['getHover', 'getDocumentSymbols'].includes(method) ? 'unbridged' : 'registered',
    );
  }
});
const manifests = readExampleManifests('examples/plugins');
function example(id: string) {
  const manifest = manifests.find((m) => m.id === id);
  assert.ok(manifest);
  return manifest;
}
test('missing, non-callable, duplicate and substituted handlers fail even at constant totals', () => {
  const memory = example('community.project-memory');
  for (const [expected, mutate] of [
    [
      'missing-handler',
      (tool: ReturnType<typeof observePluginTools>[number]) => [{ ...tool, name: 'wrong_name' }],
    ],
    ['missing-handler', () => []],
    [
      'invalid-handler',
      (tool: ReturnType<typeof observePluginTools>[number]) => [{ ...tool, hasHandler: false }],
    ],
    ['duplicate-handler', (tool: ReturnType<typeof observePluginTools>[number]) => [tool, tool]],
  ] as const) {
    const { failures } = auditPlugins([memory], (items, mode) =>
      observePluginTools(items, mode).flatMap((t) =>
        mode === 'edit' && t.name === 'memory_recall' ? mutate(t) : [t],
      ),
    );
    assert.ok(
      failures.some(
        (f) => f.reason === expected && f.owner === memory.id && f.name === 'memory_recall',
      ),
      JSON.stringify(failures),
    );
  }
});
test('real registrars silently drop one cross-kind tool and resolve cross-owner collisions by order until IA05', () => {
  const memory = example('community.project-memory');
  const todo = example('community.todo-kanban');
  const mixed = externalPluginManifestSchema.parse({
    ...memory,
    permissions: [...new Set([...memory.permissions, 'storage'])],
    contributes: {
      ...memory.contributes,
      storageTools: [{ ...todo.contributes.storageTools?.[0], name: 'memory_remember' }],
    },
  });
  const renamed = externalPluginManifestSchema.parse({
    ...memory,
    id: 'community.audit-second',
    contributes: {
      ...memory.contributes,
      workerTools: memory.contributes.workerTools?.map((t) => ({
        ...t,
        description: 'Second owner of this tool',
      })),
    },
  });
  const samePackage = auditPlugins([mixed]);
  assert.ok(
    samePackage.failures.some((f) => f.reason === 'name-conflict' && f.name === 'memory_remember'),
  );
  const observed = (items: typeof manifests) =>
    observePluginTools(items, 'edit')
      .filter((t) => t.name === 'memory_remember')
      .map((t) => t.description);
  assert.deepEqual(observed([mixed]), [mixed.contributes.storageTools?.[0]?.description]);
  assert.deepEqual(observed([memory, renamed]), [memory.contributes.workerTools?.[0]?.description]);
  assert.deepEqual(observed([renamed, memory]), ['Second owner of this tool']);
  for (const items of [
    [memory, renamed],
    [renamed, memory],
  ]) {
    const { failures } = auditPlugins(items);
    for (const owner of items)
      for (const tool of owner.contributes.workerTools ?? []) {
        assert.ok(
          failures.some(
            (f) => f.reason === 'name-conflict' && f.name === tool.name && f.owner === owner.id,
          ),
        );
      }
  }
});
