/**
 * @file 验证外部 MCP 从授权注册到首次发现的读取成本与目录边界。
 * @implementation 用合成服务、内存注册器和真实注册及搜索函数分段计数；计时单独使用普通对象，不把耗时作为门禁。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import type { EnabledMcp } from '#server/infra/skills/extensions.js';
import { registerDiscovery } from '#server/modules/runs/mcp-tools/discovery/catalog.js';
import { registerExtensionTools } from '#server/modules/runs/mcp-tools/extension-tools.js';
import type { McpTools, ToolRegistration } from '#server/modules/runs/mcp-tools/types.js';

interface RecordedTool {
  readonly description: string;
  readonly handler: (input: Record<string, unknown>) => Promise<unknown>;
}

function service(index: number, size: number, selected: number): EnabledMcp {
  const tools = Array.from({ length: size }, (_, i) => ({
    name: `findAsset_${i}`,
    description: 'Find inventory assets',
    inputSchema: { type: 'object', properties: { assetId: { type: 'string' } } },
  }));
  return {
    kind: 'mcp',
    id: `s${index}`,
    name: `s${index}`,
    projectId: 'project',
    description: 'Inventory',
    source: 'atelier',
    enabled: true,
    version: 1,
    status: 'connected',
    transport: { type: 'stdio', command: 'fixture', args: [], envNames: [] },
    tools,
    allowedTools: tools.slice(size - selected).map(({ name }) => ({ name, access: 'read' })),
  };
}

function fixture(mcp: EnabledMcp[]) {
  const live = new Map(mcp.map((server) => [server.id, server]));
  const records = new Map<McpTools[number], RecordedTool>();
  let reads = 0;
  type Host = Parameters<typeof registerExtensionTools>[0];
  const host: Partial<Host> = {
    projectId: 'project',
    mcp,
    packages: new Map(),
    verifyCurrent() {},
    getExtension(id: string) {
      reads++;
      const server = live.get(id);
      assert.ok(server);
      return server;
    },
  };
  const registration: ToolRegistration = {
    path: z.string(),
    reason: z.string(),
    mcpTools: [],
    custom: (name, description, inputSchema, handler) => {
      const handle: McpTools[number] = { name };
      records.set(handle, {
        description,
        handler: async (input) => {
          const output = await handler(z.strictObject(inputSchema).parse(input), 'id');
          return JSON.parse(JSON.stringify(output)) as unknown;
        },
      });
      return handle;
    },
  };
  return {
    host: host as Host,
    registration,
    live,
    reads: () => reads,
    recorded(handle: McpTools[number] | undefined): RecordedTool {
      assert.ok(handle);
      const entry = records.get(handle);
      assert.ok(entry);
      return entry;
    },
  };
}

async function discover(f: ReturnType<typeof fixture>, input: Record<string, unknown>) {
  const tool = f.registration.mcpTools.at(-1);
  assert.equal(tool?.name, 'mcp_discover');
  return f.recorded(tool).handler(input);
}

function mount({ host, registration }: ReturnType<typeof fixture>) {
  const external = registerExtensionTools(host, registration);
  return registerDiscovery(host, registration, external);
}

test('catalog keeps registration metadata, sparse wire indices and reserved empty namespaces', async () => {
  const empty = service(0, 1, 0);
  const server = service(1, 2, 1);
  server.name = empty.name;
  server.allowedTools.unshift({ name: 'missing', access: 'read' });
  server.tools.push({
    name: 'findAsset_1',
    description: 'unregistered shadow',
    inputSchema: { properties: { shadow: {} } },
  });
  const f = fixture([empty, server]);
  assert.deepEqual(mount(f), [{ namespace: 's0_2', count: 1 }]);
  const first = f.registration.mcpTools[0];
  assert.equal(first?.name, 'external_1_1_s0_findasset_1');
  assert.match(f.recorded(first).description, /Find inventory assets/);
  assert.deepEqual(await discover(f, { query: 'assetId' }), {
    items: [
      {
        path: 'tools.s0_2.findAsset_1',
        toolName: `mcp__atelier__${first.name}`,
        description: 'Find inventory assets',
      },
    ],
    remaining: 0,
    next: null,
  });
  assert.deepEqual(await discover(f, { query: 'shadow' }), {
    items: [],
    remaining: 0,
    next: null,
  });
});

test('a name collision or a replacement is not proof of registration', () => {
  for (const replace of [true, false]) {
    const f = fixture([service(0, 1, 1)]);
    const external = registerExtensionTools(f.host, f.registration);
    const [registered] = f.registration.mcpTools;
    assert.ok(registered);
    f.registration.mcpTools.splice(0, replace ? 1 : 0, { ...registered });
    assert.deepEqual(registerDiscovery(f.host, f.registration, external), []);
    assert.ok(!f.registration.mcpTools.some(({ name }) => name === 'mcp_discover'));
  }
});

test('failed registration propagates and never installs discovery', () => {
  const f = fixture([service(0, 2, 2)]);
  const { custom } = f.registration;
  f.registration.custom = (name, ...args) => {
    if (name.startsWith('external_0_1_')) throw new Error('registration failed');
    return custom(name, ...args);
  };
  assert.throws(() => mount(f), /registration failed/);
  assert.deepEqual(
    f.registration.mcpTools.map(({ name }) => name),
    ['external_0_0_s0_findasset_0'],
  );
});

test('live grants narrow both search and namespaces but never expand the registered set', async () => {
  const server = service(0, 2, 1);
  const f = fixture([server]);
  mount(f);
  const search = () => discover(f, { query: 'asset' });
  const list = () => discover(f, { listNamespaces: true });
  const initial = await search();
  assert.deepEqual(await list(), {
    namespaces: [{ namespace: 's0', count: 1 }],
    remaining: 0,
    next: null,
  });
  for (const change of [
    { allowedTools: [{ name: 'findAsset_1', access: 'approval' as const }] },
    { tools: [] },
    { enabled: false },
    { version: 2 },
    { projectId: 'other' },
  ]) {
    f.live.set(server.id, { ...server, ...change });
    assert.deepEqual(await search(), { items: [], remaining: 0, next: null });
    assert.deepEqual(await list(), { namespaces: [], remaining: 0, next: null });
  }
  f.live.set(server.id, service(0, 2, 2));
  assert.deepEqual(await search(), initial);
  assert.doesNotMatch(JSON.stringify(initial), /findAsset_0/);
  assert.equal(f.reads(), 13);
});

async function measure(services: number, size: number, selected: number, count: boolean) {
  const mcp = Array.from({ length: services }, (_, i) => service(i, size, selected));
  let names = 0;
  if (count) {
    for (const server of mcp) {
      for (const tool of server.tools) {
        const name = tool.name;
        Object.defineProperty(tool, 'name', {
          get() {
            names++;
            return name;
          },
        });
      }
    }
  }
  const f = fixture(mcp);
  const { host, registration, reads } = f;
  const start = performance.now();
  const external = registerExtensionTools(host, registration);
  const registered = performance.now();
  const registrationReads = names;
  const summary = registerDiscovery(host, registration, external);
  const catalogued = performance.now();
  const catalogReads = names - registrationReads;
  const namespace = `s${services - 1}`;
  const page = await discover(f, { namespace, query: 'asset' });
  const end = performance.now();
  assert.equal(registration.mcpTools.length, services * selected + 1);
  assert.equal(summary.length, services);
  assert.deepEqual(summary.at(-1), { namespace, count: selected });
  const { items, remaining } = z
    .object({ items: z.array(z.object({ path: z.string() })), remaining: z.number() })
    .parse(page);
  assert.equal(remaining, selected - 10);
  assert.ok(items.every(({ path }) => path.startsWith(`tools.${namespace}.`)));
  return {
    ms: [registered - start, catalogued - registered, end - catalogued, end - start],
    reads: [registrationReads, catalogReads, names - registrationReads - catalogReads, reads()],
  };
}

for (const [services, size, selected] of [
  [1, 30, 30],
  [1, 40, 40],
  [1, 200, 40],
  [250, 40, 40],
] as const) {
  test(`registration to first search: ${services} x ${size}/last ${selected}`, async (t) => {
    const { reads } = await measure(services, size, selected, true);
    t.diagnostic(
      `definition.name reads (register/catalog/search), getExtension: ${reads.join('/')}`,
    );
    if (process.env.MCP_CATALOG_BENCH === '1') {
      await measure(services, size, selected, false);
      const samples: number[][] = [];
      for (let i = 0; i < 7; i++) samples.push((await measure(services, size, selected, false)).ms);
      const medians = samples[0]?.map((_, i) =>
        samples
          .map((row) => row[i] ?? 0)
          .sort((a, b) => a - b)[3]
          ?.toFixed(3),
      );
      t.diagnostic(`median ms (register/catalog/search/total): ${medians?.join('/')}`);
    }
    assert.deepEqual(reads, [services * size, 0, services * size, services]);
  });
}
