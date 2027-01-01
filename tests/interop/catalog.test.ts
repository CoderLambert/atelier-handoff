/**
 * @file 验证运行工具目录和 Claude 投影使用相同的授权声明。
 * @implementation 对比真实注册器、冲突来源、运行工作树和过滤后的参数，验证未启用的宿主工具名不可被插件占用。
 * @updated 2027-01-01T02:40:18+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import {
  buildRunMcpTools,
  buildPlanEditTools,
  type RunMcpToolHost,
} from '#server/modules/runs/mcp-tools/index.js';
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import type { ToolExecutionContext } from '#server/modules/runs/capabilities/contract/types.js';
import { toolDescriptorSchema } from '#shared/tools/interop/types.js';
import { createLspManager } from '#server/modules/lsp/index.js';
import { externalPluginManifestSchema } from '#shared/plugins/index.js';
import {
  pluginInventory,
  observePluginTools,
  readExampleManifests,
} from '../../scripts/checks/agent-interop/plugin-snapshot.mjs';

const manifests = readExampleManifests('examples/plugins');
function example(id: string) {
  const manifest = manifests.find((m) => m.id === id);
  assert.ok(manifest);
  return manifest;
}

test('cross-owner calls cannot select a handler by an ambiguous bare name', async () => {
  const memory = example('community.project-memory');
  const renamed = externalPluginManifestSchema.parse({ ...memory, id: 'community.second' });
  for (const owners of [
    [memory, renamed],
    [renamed, memory],
  ]) {
    const tools = observePluginTools(owners, 'edit');
    assert.equal(tools.length, 8);
    assert.equal(
      tools.some((t) => t.publicName === 'memory_remember'),
      false,
    );
    const fixture = inventory(owners);
    const routed: string[] = [];
    fixture.host.pluginWorkerHost = { call: async (id, method) => routed.push(id + '/' + method) };
    const { catalog, claude } = both(fixture.host);
    assert.equal(claude.mcpInputs.has('mcp__atelier__memory_recall'), false);
    for (const { owner, publicName } of tools.filter((t) => t.name === 'memory_recall')) {
      const entry = catalog.tools.get(publicName);
      assert.ok(entry);
      await entry.handler(entry.parseArguments({}), context);
      assert.equal(routed.at(-1), owner + '/tools.recall');
    }
  }
});

const context: ToolExecutionContext = {
  scope: { kind: 'workspace', projectId: 'inventory' },
  sessionId: 'inventory',
  runId: 'inventory',
  generation: 1,
  actor: { kind: 'main' },
  toolCallId: 'tool',
  signal: new AbortController().signal,
};

function unexpected(): never {
  throw new Error('unexpected dispatch');
}

function inventory(owners = manifests) {
  const { host: base, installed } = pluginInventory(owners, 'edit');
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const signal = new AbortController().signal;
  const host: RunMcpToolHost = {
    ...base,
    toolContext,
    signal,
    toolSignal: () => toolContext.getStore() ?? signal,
    allowed: () => true,
    verifyCurrent: () => {},
    verifyDispatch: async () => {},
    event: () => {},
    branchSignal: () => undefined,
    sendInsertion: () => {},
    finishTool: () => undefined,
    cleanError: String,
  };
  return { host, installed };
}

function both(host: RunMcpToolHost) {
  const catalog = buildRunToolCatalog(host);
  const claude = buildRunMcpTools(host);
  assert.deepEqual(catalog.diagnostics, claude.diagnostics);
  assert.deepEqual(
    [...catalog.tools.keys()],
    claude.mcpTools.map((t) => t.name),
  );
  assert.deepEqual(
    [...claude.mcpInputs.keys()],
    claude.mcpTools.map((t) => 'mcp__atelier__' + t.name),
  );
  for (const binding of catalog.tools.values()) {
    const encoded = JSON.stringify(binding.descriptor);
    assert.doesNotMatch(encoded, /atelierTicket/);
    assert.deepEqual(toolDescriptorSchema.parse(JSON.parse(encoded)), binding.descriptor);
  }
  return { catalog, claude };
}

test('legacy duplicates stay quarantined even if readonly mode filters the write handler', () => {
  const memory = example('community.project-memory');
  const todo = example('community.todo-kanban');
  const mixed = externalPluginManifestSchema.parse({
    ...memory,
    contributes: {
      ...memory.contributes,
      storageTools: [{ ...todo.contributes.storageTools?.[0], name: 'memory_remember' }],
    },
  });
  for (const mode of ['edit', 'readonly'] as const) {
    const { host } = pluginInventory([mixed], mode);
    const events: string[] = [];
    const { catalog } = both({ ...host, event: (type) => events.push(type) });
    assert.deepEqual(events, ['mcp.registration_conflict']);
    assert.equal(catalog.tools.has('memory_remember'), false);
    assert.equal(catalog.diagnostics[0]?.kind, 'duplicate');
    assert.equal(catalog.tools.has('memory_list'), true);
  }
});

test('run scope, proposal, compact, side discussion and retry retain the original tool bounds', () => {
  const { host } = inventory();
  const collect = (patch: Partial<RunMcpToolHost['run']>) => [
    ...both({
      ...host,
      run: { ...host.run, ...patch },
      projectId: patch.projectId === null ? null : host.projectId,
    }).catalog.tools.keys(),
  ];
  assert.deepEqual(collect({ purpose: 'compact' }), []);
  assert.deepEqual(collect({ sideChat: { mode: 'discussion', routeKey: 'route' } }), []);
  assert.deepEqual(collect({ purpose: 'plan-proposal' }), [
    'request_clarification',
    'update_plan',
    'publish_artifact',
  ]);
  assert.deepEqual(collect({ projectId: null, workspaceFreeToolPolicy: 'text_only' }), []);
  assert.deepEqual(collect({ projectId: null }), ['render_ui']);
  assert.deepEqual(buildPlanEditTools(host).names, ['delete_file']);
  host.terminals = { listForAgent: () => [], snapshot: unexpected, sendInput: unexpected };
  for (const patch of [{ retryOf: 'earlier' }, { mode: 'readonly' }] as const) {
    const names = collect(patch);
    assert.ok(names.includes('terminal_snapshot'));
    assert.ok(!names.includes('terminal_input'));
  }
  assert.ok(!collect({ retryOf: 'earlier' }).includes('open_workbench_panel'));
  const read = collect({ mode: 'readonly' });
  assert.ok(!read.includes('memory_remember'));
  assert.ok(read.includes('memory_recall'));
});

test('catalog and Claude project all audited plugin names with identical read policy and nested schema', () => {
  for (const mode of ['edit', 'readonly'] as const) {
    const { host } = pluginInventory(manifests, mode);
    const { catalog } = both(host);
    assert.deepEqual(catalog.diagnostics, []);
    const entries = [...catalog.tools.values()].filter((t) =>
      t.descriptor.source.sourceKind.startsWith('plugin-'),
    );
    assert.equal(entries.length, mode === 'edit' ? 25 : 17);
    for (const { descriptor } of entries) {
      assert.equal(descriptor.source.localName, descriptor.publicName);
      if (mode === 'readonly') assert.equal(descriptor.access, 'read');
    }
    const move = catalog.tools.get('todo_move');
    assert.ok(move);
    if (mode === 'readonly') assert.throws(() => move.parseArguments({ operation: 'upsert' }));
    else assert.deepEqual(move.parseArguments({ operation: 'upsert' }), { operation: 'upsert' });
  }
});

test('approval cannot dispatch a changed storage package and read calls honor live worker revocation', async () => {
  const { host, installed } = inventory();
  const todo = installed.find((t) => t.id === 'community.todo-kanban');
  const memory = installed.find((t) => t.id === 'community.project-memory');
  assert.ok(todo && memory);
  host.approve = async () => {
    todo.packageDigest = '1'.repeat(64);
  };
  const { tools } = buildRunToolCatalog(host);
  const upsert = tools.get('todo_upsert');
  const read = tools.get('memory_list');
  assert.ok(upsert && read);
  assert.equal(upsert.descriptor.revision, todo.packageDigest);
  await assert.rejects(upsert.handler(upsert.parseArguments({ id: 'a', value: {} }), context), {
    code: 'PLUGIN_PACKAGE_CHANGED',
  });
  memory.grantedPermissions = [];
  await assert.rejects(read.handler({}, context), { code: 'PLUGIN_PERMISSION_DENIED' });
});

test('LSP, terminal and workbench handlers share the run context and cancellation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-ia05-'));
  const lsp = createLspManager({ resolveProjectRoot: (id) => (id === 'inventory' ? root : null) });
  try {
    await writeFile(join(root, 'tsconfig.json'), '{"compilerOptions":{"strict":true}}');
    await writeFile(join(root, 'file.ts'), 'export const broken:number="oops";');
    const { host } = inventory([]);
    const events: string[] = [];
    host.workingDirectory = root;
    host.lsp = lsp;
    host.terminals = {
      listForAgent: (id) => {
        assert.equal(id, 'inventory');
        return [];
      },
      snapshot: unexpected,
      sendInput: unexpected,
    };
    host.event = (type) => events.push(type);
    host.hasActiveUiClient = () => true;
    const { catalog } = both(host);
    const diag = catalog.tools.get('lsp_diagnostics');
    const terminal = catalog.tools.get('terminal_list');
    const action = catalog.tools.get('open_workbench_panel');
    assert.ok(diag && terminal && action);
    assert.equal(diag.descriptor.source.ownerId, 'atelier.lsp');
    assert.equal(terminal.descriptor.access, 'read');
    assert.deepEqual(action.descriptor.source, {
      sourceKind: 'workbench',
      ownerId: 'workbench.openPanel',
      localName: 'open_workbench_panel',
    });
    assert.equal(action.descriptor.access, 'ui');
    assert.throws(() => diag.parseArguments({ path: 'file.ts', actor: 'main' }));
    const input = diag.parseArguments({ path: ' file.ts ', waitMs: 8000 });
    const diagnostics = z
      .object({ diagnostics: z.array(z.object({ severity: z.string(), path: z.string() })) })
      .parse(await diag.handler(input, context));
    assert.ok(diagnostics.diagnostics.some((d) => d.path === 'file.ts' && d.severity === 'error'));
    await assert.rejects(diag.handler(input, { ...context, sessionId: 'other' }), /scope mismatch/);
    await assert.rejects(diag.handler(input, { ...context, signal: AbortSignal.abort() }), {
      name: 'AbortError',
    });
    assert.deepEqual(await terminal.handler({}, context), { terminals: [] });
    await action.handler(action.parseArguments({ surface: 'terminal' }), context);
    assert.deepEqual(events, ['ui.action']);
    host.hasActiveUiClient = () => false;
    assert.equal(buildRunToolCatalog(host).tools.has('open_workbench_panel'), false);
  } finally {
    await lsp.disposeAll();
    await rm(root, { recursive: true, force: true });
  }
});

test('reserved names, secondary alias collisions and unsupported shapes never publish the wrong handler', () => {
  const memory = example('community.project-memory');
  function worker(id: string, name: string, parameters?: unknown) {
    return externalPluginManifestSchema.parse({
      ...memory,
      id,
      contributes: {
        ...memory.contributes,
        workerTools: [{ ...memory.contributes.workerTools?.[1], name, parameters }],
      },
    });
  }
  const owners = [worker('community.first', 'same_name'), worker('community.second', 'same_name')];
  const alias = observePluginTools(owners, 'edit')[0]?.publicName;
  assert.ok(alias);
  const { host } = inventory([
    ...owners,
    worker('community.third', alias),
    worker('community.fourth', 'read_tool_output'),
    worker('community.fifth', 'mcp_discover'),
    worker('community.offline', 'terminal_input'),
    worker('community.hover', 'lsp_hover'),
    worker('community.symbols', 'lsp_document_symbols'),
    worker('community.sixth', 'unsupported_inputs', { actor: { type: 'string' } }),
  ]);
  const catalog = buildRunToolCatalog(host);
  assert.equal(catalog.tools.has(alias), false);
  assert.equal(catalog.tools.get('read_tool_output')?.descriptor.source.sourceKind, 'builtin');
  assert.equal(catalog.tools.has('mcp_discover'), false);
  assert.equal(catalog.tools.has('terminal_input'), false);
  assert.equal(catalog.tools.has('lsp_hover'), false);
  assert.equal(catalog.tools.has('lsp_document_symbols'), false);
  assert.equal(catalog.tools.has('unsupported_inputs'), false);
  assert.ok(
    catalog.diagnostics.some(
      (d) => d.kind === 'unsupported' && d.source.ownerId === 'community.sixth',
    ),
  );
  const claude = buildRunMcpTools(host);
  assert.equal(claude.mcpInputs.has('mcp__atelier__' + alias), false);
  assert.equal(claude.mcpInputs.has('mcp__atelier__unsupported_inputs'), true);
});

test('discovery preserves wire names and excludes the private schema metadata of a mounted tool', () => {
  const { host } = inventory();
  host.mcp = [
    {
      kind: 'mcp',
      id: 'external-id',
      projectId: 'inventory',
      version: 5,
      name: 'data',
      description: '',
      enabled: true,
      source: 'atelier',
      transport: { type: 'stdio', command: 'fixture', args: [], envNames: [] },
      status: 'connected',
      shareAcrossProjects: false,
      allowedTools: [{ name: 'lookup', access: 'read' }],
      tools: [
        {
          name: 'lookup',
          description: 'Search items',
          inputSchema: { type: 'object', properties: { key: { default: 'private-credential' } } },
        },
      ],
    },
  ];
  host.skillBindings = [
    {
      skill: { id: 'skill-id', name: 'sample', version: 7 },
      binding: {
        kind: 'http',
        name: 'sample_lookup',
        url: 'https://example.invalid/',
        parameter: 'id',
        description: 'Read a record',
      },
    },
  ];
  const { catalog, claude } = both(host);
  const external = catalog.tools.get('external_0_0_data_lookup');
  assert.deepEqual(external?.descriptor.source, {
    sourceKind: 'external-mcp',
    ownerId: 'external-id',
    localName: 'lookup',
  });
  assert.equal(external?.descriptor.revision, '5');
  assert.equal(
    catalog.tools.get('skill_tool_0_sample_lookup')?.descriptor.source.ownerId,
    'skill-id',
  );
  assert.equal(claude.deferredMcpTools, true);
  assert.ok(catalog.tools.has('mcp_discover'));
  host.deferredToolLoading = false;
  assert.ok(!both(host).catalog.tools.has('mcp_discover'));
  assert.doesNotMatch(JSON.stringify(external?.descriptor), /private-credential/);
});
