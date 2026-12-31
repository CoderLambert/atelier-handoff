/**
 * @file 验证跨引擎工具描述、调用边界与名称映射。
 * @implementation 用内置、插件、工作台动作和冲突样本反查公开信息与可信执行上下文的隔离。
 * @updated 2027-01-01T01:59:38+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  toolDescriptorSchema,
  toolIdentity,
  toolRequestSchema,
  toolVisibilitySchema,
  type ToolSource,
} from '#shared/tools/interop/types.js';
import { bindTool } from '#server/modules/runs/capabilities/contract/binding.js';
import { resolveToolNames } from '#server/modules/runs/capabilities/contract/names.js';

const builtin: ToolSource = {
  sourceKind: 'builtin',
  ownerId: 'atelier.lsp',
  localName: 'lsp_diagnostics',
};
const plugin: ToolSource = {
  sourceKind: 'plugin-worker',
  ownerId: 'community.api-studio',
  localName: 'api_get_endpoint',
};
const ui: ToolSource = {
  sourceKind: 'workbench',
  ownerId: 'workbench.openPanel',
  localName: 'open_workbench_panel',
};

test('descriptors round-trip without leaking handlers, credentials, tickets or server context', () => {
  const secret = 'private-fixture';
  for (const source of [builtin, plugin, ui]) {
    const binding = bindTool(
      {
        source,
        revision: 'v1',
        publicName: source.localName,
        description: 'Inspect an item',
        access: 'read',
        scope: 'workspace',
        resultBudgetBytes: 65536,
      },
      { path: z.string().min(1) },
      async ({ path }, ctx) => [path, ctx.toolCallId, secret],
    );
    const encoded = JSON.stringify(binding.descriptor);
    assert.deepEqual(toolDescriptorSchema.parse(JSON.parse(encoded)), binding.descriptor);
    assert.doesNotMatch(encoded, /private-fixture|handler|atelierTicket|credentials|toolCallId/);
    assert.deepEqual(binding.descriptor.inputSchema.required, ['path']);
    assert.deepEqual(binding.parseArguments({ path: 'demo' }), { path: 'demo' });
    assert.throws(() => binding.parseArguments({ path: '' }));
    assert.throws(() => binding.parseArguments({ path: 'demo', unexpected: 1 }));
    for (const key of ['credentials', 'handler', 'atelierTicket', 'context']) {
      assert.equal(
        toolDescriptorSchema.safeParse({ ...binding.descriptor, [key]: secret }).success,
        false,
      );
    }
    assert.equal(
      toolDescriptorSchema.safeParse({ ...binding.descriptor, source: { ...source, extra: true } })
        .success,
      false,
    );
  }
});

test('only request id, public name and JSON arguments cross the transport boundary', () => {
  const request = { requestId: 0, name: builtin.localName, arguments: { path: 'app.ts' } };
  assert.deepEqual(toolRequestSchema.parse(request), request);
  for (const key of [
    'actor',
    'subagentId',
    'generation',
    'sessionId',
    'atelierTicket',
    'context',
    'ticket',
    'projectId',
    '__proto__',
  ]) {
    assert.equal(toolRequestSchema.safeParse({ ...request, [key]: 'spoofed' }).success, false);
    assert.equal(
      toolRequestSchema.safeParse({ ...request, arguments: { [key]: 'spoofed' } }).success,
      false,
    );
  }
  assert.equal(
    toolRequestSchema.safeParse({ ...request, arguments: { path: () => null } }).success,
    false,
  );
  assert.deepEqual(toolVisibilitySchema.parse({ status: 'hidden', reason: 'revoked' }), {
    status: 'hidden',
    reason: 'revoked',
  });
  assert.equal(toolVisibilitySchema.safeParse({ status: 'hidden' }).success, false);
  assert.equal(
    toolVisibilitySchema.safeParse({ status: 'visible', reason: 'revoked' }).success,
    false,
  );
});

test('source identity and public names are stable, qualified and independent of iteration order', () => {
  const other = { ...plugin, ownerId: 'community.api_studio' };
  const fromStorage = { ...plugin, sourceKind: 'plugin-storage' } satisfies ToolSource;
  assert.notEqual(toolIdentity(plugin), toolIdentity(other));
  assert.notEqual(toolIdentity(plugin), toolIdentity(fromStorage));
  const long = { ...plugin, localName: 'x'.repeat(64) };
  const sources = [builtin, ui, plugin, other, { ...plugin, localName: builtin.localName }, long];
  const names = resolveToolNames(sources);
  assert.deepEqual([...names], [...resolveToolNames([...sources].reverse())]);
  assert.equal(names.get(toolIdentity(builtin)), builtin.localName);
  assert.equal(names.get(toolIdentity(ui)), ui.localName);
  assert.equal(new Set(names.values()).size, sources.length);
  assert.equal([...names.values()].includes(plugin.localName), false);
  for (const name of names.values())
    assert.match('mcp__atelier__' + name, /^[A-Za-z0-9_-]{1,64}$/u);
  assert.throws(() => resolveToolNames([plugin, plugin]));
  assert.throws(() => resolveToolNames([plugin, fromStorage]));
});

test('storage and worker aliases never collide with a protected action or a real short name', () => {
  const shadow = { ...ui, sourceKind: 'plugin-worker' } satisfies ToolSource;
  const map = resolveToolNames([shadow, ui]);
  assert.deepEqual([...map], [...resolveToolNames([ui, shadow])]);
  assert.equal(map.get(toolIdentity(ui)), ui.localName);
  const alias = map.get(toolIdentity(shadow));
  assert.ok(alias);
  assert.notEqual(alias, ui.localName);
  assert.throws(() => resolveToolNames([ui, shadow, { ...plugin, localName: alias }]));
});

test('plugin parameters and UI input are projected without defaults, preserving runtime checks', async () => {
  const metadata = {
    revision: 'v2',
    description: 'Inspect a resource',
    scope: 'workspace',
    resultBudgetBytes: 4096,
  } as const;
  const api = bindTool(
    { ...metadata, source: plugin, publicName: plugin.localName, access: 'read' },
    { endpointId: z.string().trim().min(1), envId: z.string().default('private-fixture') },
    async (args, ctx) => [args.endpointId, args.envId, ctx.toolCallId],
  );
  const action = bindTool(
    { ...metadata, source: ui, publicName: ui.localName, access: 'ui' },
    { surface: z.enum(['git', 'terminal']) },
    async ({ surface }) => surface,
  );
  assert.deepEqual(api.descriptor.inputSchema.required, ['endpointId']);
  assert.doesNotMatch(JSON.stringify(api.descriptor), /private-fixture/);
  assert.throws(() => action.parseArguments({ surface: 'other' }));
  assert.equal(action.parseArguments({ surface: 'terminal' }).surface, 'terminal');
  assert.throws(() =>
    bindTool(
      { ...metadata, source: plugin, publicName: plugin.localName, access: 'read' },
      { atelierTicket: z.string() },
      async () => null,
    ),
  );
  const parsed = api.parseArguments({ endpointId: '  example ' });
  assert.deepEqual(
    await api.handler(parsed, {
      actor: { kind: 'main' },
      toolCallId: 'server-id',
      sessionId: 'a',
      runId: 'b',
      generation: 1,
      scope: { kind: 'workspace', projectId: 'p' },
      signal: new AbortController().signal,
    }),
    ['example', 'private-fixture', 'server-id'],
  );
});

test('declared business keys cannot override trusted run or scope', async () => {
  const request = {
    requestId: 'transport',
    name: 'get_last_task_output',
    arguments: { runId: 'script-1', scope: 'global', requestId: 'business', toolCallId: 'past' },
  };
  for (const key of ['runId', 'scope', 'sdkPromptId', 'toolCallId']) {
    assert.equal(toolRequestSchema.safeParse({ ...request, [key]: 'spoofed' }).success, false);
  }
  const tool = bindTool(
    {
      source: {
        sourceKind: 'plugin-worker',
        ownerId: 'community.task-runner',
        localName: request.name,
      },
      publicName: request.name,
      revision: 'v1',
      description: 'Read script result',
      scope: 'workspace',
      access: 'read',
      resultBudgetBytes: 4096,
    },
    {
      runId: z.string(),
      scope: z.enum(['global', 'project']),
      requestId: z.string(),
      toolCallId: z.string(),
    },
    async (args, context) => [args.runId, context.runId, context.scope.kind],
  );
  const input = toolRequestSchema.parse(request);
  assert.deepEqual(
    await tool.handler(tool.parseArguments(input.arguments), {
      actor: { kind: 'main' },
      toolCallId: 'server-id',
      sessionId: 'a',
      runId: 'run-id',
      generation: 1,
      scope: { kind: 'workspace', projectId: 'p' },
      signal: new AbortController().signal,
    }),
    ['script-1', 'run-id', 'workspace'],
  );
});

test('nested schema metadata cannot enter public tool descriptions in either direction', () => {
  const secret = 'metadata-fixture';
  const { descriptor } = bindTool(
    {
      source: plugin,
      publicName: plugin.localName,
      access: 'read',
      scope: 'workspace',
      revision: 'v1',
      description: 'Search items',
      resultBudgetBytes: 4096,
    },
    {
      items: z.array(
        z.object({
          id: z
            .string()
            .min(1)
            .meta({ credentials: secret, example: secret, internal: secret })
            .describe('Item ID'),
        }),
      ),
    },
    async () => null,
  );
  assert.doesNotMatch(JSON.stringify(descriptor), /metadata-fixture/);
  assert.match(JSON.stringify(descriptor), /Item ID/);
  for (const key of [
    'credentials',
    'example',
    'internal',
    'default',
    'examples',
    'atelierTicket',
  ]) {
    const forged = {
      ...descriptor,
      inputSchema: {
        ...descriptor.inputSchema,
        properties: {
          items: {
            type: 'array',
            items: { type: 'object', properties: { id: { type: 'string', [key]: secret } } },
          },
        },
      },
    };
    assert.equal(toolDescriptorSchema.safeParse(forged).success, false, key);
  }
});
