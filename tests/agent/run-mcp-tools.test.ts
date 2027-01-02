/**
 * @file 验证运行 MCP 工具装配、语义化外部工具名、调用边界和审批语义。
 * @implementation 通过真实 SDK 工具定义及派发替身核对子代理草稿预览、服务隔离、续读、票据和授权漂移。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import test from 'node:test';
import { z } from 'zod';
import type { EnabledMcp } from '../../server/infra/skills/extensions.js';
import { supportsDeferredMcpToolLoading } from '../../server/modules/runs/mcp-tools/disclosure-policy.js';
import { invokeCheckedMcp } from '../../server/modules/runs/mcp-tools/checked-mcp.js';
import {
  buildRunMcpTools,
  type RunMcpToolHost,
} from '../../server/modules/runs/mcp-tools/index.js';
import type { RequestedOperation } from '../../server/infra/agent/permissions.js';
import { AppError, type Extension, type Run, type SkillToolBinding } from '../../shared/types.js';

const args = { value: '广州' };
const workingDirectory = '/workspace';
const skill = {
  kind: 'skill',
  id: 'skill',
  projectId: 'project',
  version: 1,
  name: 'forecast',
  description: '',
  source: 'atelier',
  enabled: true,
  body: '',
  supported: true,
  userInvocable: true,
} satisfies Extension;

function service(access: 'read' | 'approval', shared = false): EnabledMcp {
  return {
    kind: 'mcp',
    id: 'mcp',
    projectId: shared ? 'other-project' : 'project',
    name: 'data',
    description: '',
    source: 'atelier',
    enabled: true,
    version: 1,
    status: 'connected',
    shareAcrossProjects: shared,
    transport: { type: 'stdio', command: 'fixture', args: [], envNames: [] },
    allowedTools: [{ name: 'lookup', access }],
    tools: [{ name: 'lookup', description: 'Look up a value.', inputSchema: { type: 'object' } }],
  };
}

function unexpected(): never {
  throw new Error('unexpected fixture operation');
}

function fixture(server: EnabledMcp, mode: Run['mode'] = 'edit', withBinding = false) {
  const run: Run = {
    id: 'run',
    sessionId: 'session',
    projectId: 'project',
    prompt: '',
    status: 'running',
    mode,
    approvalMode: 'automatic',
    createdAt: '2026-11-27T00:00:00Z',
    startedAt: null,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway: 'https://example.invalid', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  };
  const binding: SkillToolBinding = {
    kind: 'mcp',
    name: 'lookup',
    extensionId: server.id,
    tool: 'lookup',
  };
  const extensions = new Map<string, Extension>([
    [server.id, server],
    [skill.id, skill],
  ]);
  const cancellation = new AbortController();
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const toolWork = new Map<Promise<unknown>, string | undefined>();
  const approvals: RequestedOperation[] = [];
  const events: { type: string; payload: Record<string, unknown> }[] = [];
  const errors: unknown[] = [];
  const finished: { id: string; ok: boolean; output: string }[] = [];
  const insertionWorkSizes: number[] = [];
  const host: RunMcpToolHost = {
    run,
    projectId: run.projectId,
    workingDirectory,
    native: false,
    automaticApproval: true,
    allowed: (capability) => capability !== 'command',
    verifyCurrent: () => host.toolSignal().throwIfAborted(),
    verifyDispatch: async () => host.verifyCurrent(),
    signal: cancellation.signal,
    toolSignal: () => toolContext.getStore() ?? cancellation.signal,
    branchSignal: () => undefined,
    toolContext,
    toolWork,
    commands: new Set(),
    sendInsertion: () => insertionWorkSizes.push(toolWork.size),
    claimTool: (ticket, name, input) =>
      ticket === 'ticket' && name.startsWith('mcp__atelier__') && 'arguments' in input
        ? { id: 'tool-call' }
        : undefined,
    finishTool: (id, ok, output) => {
      finished.push({ id, ok, output });
      return undefined;
    },
    cleanError: (error) => {
      errors.push(error);
      return error instanceof Error ? error.message : '执行失败。';
    },
    pagedOutputIds: new Set(),
    updatePlan: unexpected,
    requestClarification: (question) => question,
    getTool: unexpected,
    getExtension: (id) => extensions.get(id) ?? unexpected(),
    event: (type, payload) => events.push({ type, payload }),
    approve: async (operation) => approvals.push(operation),
    writeProject: unexpected,
    artifacts: { publish: unexpected, publishScreenshot: unexpected, toolOutput: unexpected },
    mcp: withBinding ? [] : [server],
    skillBindings: withBinding ? [{ skill, binding }] : [],
    readSkillBindings: () => [binding],
    weatherEnabled: true,
    packages: new Map(),
    storage: '/data',
    executePackage: unexpected,
  };
  return {
    host,
    extensions,
    cancellation,
    approvals,
    events,
    errors,
    finished,
    toolWork,
    insertionWorkSizes,
  };
}

function invoke(
  { mcpTools }: ReturnType<typeof buildRunMcpTools>,
  name: string,
  ticket = 'ticket',
) {
  const registered = mcpTools.find((entry) => entry.name === name);
  assert.ok(registered, `missing ${name}`);
  return registered.handler({ arguments: args, atelierTicket: ticket }, {});
}

test('MCP discovery returns registered select targets, never dispatches, and drops revoked tools', async () => {
  const server = service('approval');
  server.tools.push({ name: 'secret', description: 'hidden' });
  const { host, extensions, approvals, finished } = fixture(server);
  host.claimTool = (ticket) => (ticket === 'ticket' ? { id: 'discovery' } : undefined);
  const built = buildRunMcpTools(host, unexpected);
  const discover = built.mcpTools.find((t) => t.name === 'mcp_discover');
  assert.ok(discover);
  const parse = built.mcpInputs.get('mcp__atelier__mcp_discover');
  assert.ok(parse);
  for (const args of [
    { offset: -1 },
    { limit: 0 },
    { limit: 1000 },
    { query: 'x'.repeat(513) },
    { unknown: true },
  ])
    assert.throws(() => parse(args));
  const search = async () => {
    await discover.handler({ namespace: 'data', atelierTicket: 'ticket' }, {});
    return finished.at(-1)?.output;
  };
  const catalog = await discover.handler({ listNamespaces: true, atelierTicket: 'ticket' }, {});
  assert.match(JSON.stringify(catalog.content), /namespaces/u);
  const output = await search();
  assert.ok(output);
  assert.match(output, /tools.data.lookup/u);
  assert.match(output, /mcp__atelier__external_0_0_data_lookup/u);
  assert.doesNotMatch(output, /secret/u);
  assert.ok(built.mcpInputs.has('mcp__atelier__external_0_0_data_lookup'));
  extensions.set(server.id, { ...server, allowedTools: [] });
  assert.doesNotMatch((await search()) ?? '', /lookup/u);
  assert.equal(approvals.length, 0);
  assert.ok(
    !buildRunMcpTools({ ...host, deferredToolLoading: false }).mcpTools.some(
      (t) => t.name === 'mcp_discover',
    ),
  );
});

test('deleting one namespace keeps other discovery results; disconnected tools cannot execute', async () => {
  const server = service('read');
  const { host, extensions } = fixture(server);
  host.mcp = [{ ...server, id: 'removed', name: 'deleted' }, server];
  host.claimTool = () => ({ id: 'id' });
  host.getExtension = (id) => {
    const found = extensions.get(id);
    if (!found) throw new AppError('NOT_FOUND', 'deleted', 404);
    return found;
  };
  let dispatched = false;
  const built = buildRunMcpTools(host, async () => {
    dispatched = true;
    return 'unexpected';
  });
  const discover = built.mcpTools.find((t) => t.name === 'mcp_discover');
  assert.ok(discover);
  const response = await discover.handler({}, {});
  assert.match(JSON.stringify(response.content), /tools.data.lookup/u);
  assert.doesNotMatch(JSON.stringify(response.content), /deleted/u);
  extensions.set(server.id, { ...server, status: 'failed' });
  await invoke(built, 'external_1_0_data_lookup');
  assert.equal(dispatched, false);
});

// OpenCode 7daf7e71 tool-paths.test.ts: search scopes to a nested namespace subtree.
test('OpenCode slack.admin includes its callable parent and descendants, not administrator', async () => {
  const server = service('read');
  server.name = 'slack';
  server.tools = Object.entries({
    admin: 'Admin',
    'admin.invite': 'Invite',
    'admin.users.list': 'List users',
    'administrator.list': 'List administrators',
    read: 'Read Slack',
  }).map(([name, description]) => ({ name, description }));
  server.allowedTools = server.tools.map(({ name }) => ({ name, access: 'read' }));
  const { host } = fixture(server);
  host.claimTool = () => ({ id: 'id' });
  const { mcpTools, mcpInputs } = buildRunMcpTools(host, unexpected);
  const discovery = mcpTools.find((t) => t.name === 'mcp_discover');
  assert.ok(discovery);
  const run = async (request: Record<string, string>) => {
    const result = await discovery.handler(request, {});
    const content = result.content[0];
    assert.ok(content?.type === 'text');
    const parsed = z
      .object({ items: z.array(z.object({ path: z.string(), toolName: z.string() })) })
      .parse(JSON.parse(content.text));
    for (const item of parsed.items) assert.ok(mcpInputs.has(item.toolName));
    return parsed.items.map((item) => item.path);
  };
  assert.deepEqual(await run({ query: '', namespace: 'slack.admin' }), [
    'tools.slack.admin',
    'tools.slack.admin.invite',
    'tools.slack.admin.users.list',
  ]);
  assert.deepEqual(await run({ query: 'tools.slack.admin.users.list' }), [
    'tools.slack.admin.users.list',
  ]);
});

test('discovery preserves wire identifiers after path normalization collisions', async () => {
  const server = service('read');
  server.allowedTools = ['lookup..item', 'lookup__item'].map((name) => ({ name, access: 'read' }));
  server.tools = server.allowedTools.map(({ name }) => ({ name, description: name }));
  const { host } = fixture(server);
  host.claimTool = () => ({ id: 'id' });
  const { mcpTools } = buildRunMcpTools(host, unexpected);
  const discovery = mcpTools.find((t) => t.name === 'mcp_discover');
  assert.ok(discovery);
  const result = await discovery.handler({ namespace: 'data' }, {});
  assert.deepEqual(result.content, [
    {
      type: 'text',
      text: JSON.stringify({
        items: [
          {
            path: 'tools.data.lookup__item',
            toolName: 'mcp__atelier__external_0_0_data_lookup_item',
            description: 'lookup..item',
          },
          {
            path: 'tools.data.lookup__item_2',
            toolName: 'mcp__atelier__external_0_1_data_lookup_item',
            description: 'lookup__item',
          },
        ],
        remaining: 0,
        next: null,
      }),
    },
  ]);
});

test('cold discovery selects the requested service among identical tools and survives another service returning 404', async () => {
  for (const order of [
    ['alpha', 'beta'],
    ['beta', 'alpha'],
  ]) {
    const servers = order.map((name) => ({ ...service('read'), name, id: name }));
    const { host, extensions } = fixture(service('read'));
    host.mcp = servers;
    for (const s of servers) extensions.set(s.id, s);
    host.claimTool = () => ({ id: 'call' });
    const calls: string[] = [];
    const built = buildRunMcpTools(host, async (server) => {
      calls.push(server.name);
      if (server.name === 'alpha')
        throw new AppError('MCP_TOOL_FAILED', 'HTTP 404: Not Found', 502);
      return 'ok';
    });
    const discover = built.mcpTools.find((t) => t.name === 'mcp_discover');
    assert.ok(discover);
    for (const namespace of ['alpha', 'beta']) {
      const page = await discover.handler({ namespace, query: 'lookup' }, {});
      const block = page.content[0];
      assert.ok(block?.type === 'text');
      const { items } = z
        .object({ items: z.tuple([z.object({ toolName: z.string() })]) })
        .parse(JSON.parse(block.text));
      const result = await invoke(built, items[0].toolName.replace('mcp__atelier__', ''));
      if (namespace === 'alpha') {
        assert.equal(result.isError, true);
        assert.match(JSON.stringify(result.content), /404.*read-only/iu);
      } else assert.match(JSON.stringify(result.content), /ok/u);
    }
    assert.deepEqual(calls, ['alpha', 'beta']);
  }
});

for (const [reason, target, env] of [
  [
    'provider opt-out',
    { protocol: 'deepseek', baseUrl: 'https://example.invalid', deferredToolLoading: false },
    {},
  ],
  [
    'environment opt-out',
    { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com' },
    { ENABLE_TOOL_SEARCH: '0' },
  ],
  ['unverified proxy', { protocol: 'anthropic-messages', baseUrl: 'https://proxy.invalid' }, {}],
] as const) {
  test(`eager MCP after ${reason} dispatches only the selected lookup and rejects stale calls`, async () => {
    const alpha = { ...service('read'), id: 'alpha', name: 'alpha' };
    const beta = { ...service('read'), id: 'beta', name: 'beta' };
    const { host, extensions } = fixture(alpha);
    extensions.set(beta.id, beta);
    host.mcp = [alpha, beta];
    host.claimTool = () => ({ id: 'call' });
    const calls: string[] = [];
    const built = buildRunMcpTools(
      { ...host, deferredToolLoading: supportsDeferredMcpToolLoading(target, env) },
      async (server) => {
        calls.push(server.id);
        return 'beta-result';
      },
    );
    assert.equal(
      built.mcpTools.some((tool) => tool.name === 'mcp_discover'),
      false,
    );
    const name = 'external_1_0_beta_lookup';
    assert.match(JSON.stringify((await invoke(built, name)).content), /beta-result/u);
    extensions.set(beta.id, { ...beta, status: 'failed' });
    assert.equal((await invoke(built, name)).isError, true);
    assert.deepEqual(calls, ['beta']);
  });
}

test('external receipt continuation follows registered page tool to the end without replaying MCP', async () => {
  const { host } = fixture(service('read'));
  const raw = '项目'.repeat(10001);
  let dispatches = 0;
  host.claimTool = (_, name) => ({ id: name.endsWith('read_tool_output') ? 'reader' : 'source' });
  host.getTool = (id) => ({
    id,
    sessionId: 'session',
    runId: 'run',
    status: 'succeeded',
    name:
      id === 'reader' ? 'mcp__atelier__read_tool_output' : 'mcp__atelier__external_0_0_data_lookup',
    inputSummary: '',
    output: '',
    startedAt: '',
    endedAt: null,
  });
  host.finishTool = (id) => host.getTool(id);
  host.artifacts.toolOutput = async (id) => {
    assert.equal(id, 'source');
    return raw;
  };
  const built = buildRunMcpTools(host, async () => {
    dispatches++;
    return raw;
  });
  const schema = z.object({
    excerpt: z.string(),
    nextOffset: z.number().nullable(),
    continuation: z
      .object({
        tool: z.string(),
        arguments: z.object({
          toolCallId: z.string(),
          view: z.literal('receipt'),
          offset: z.number(),
          limit: z.number(),
        }),
      })
      .nullable(),
  });
  let response = await invoke(built, 'external_0_0_data_lookup');
  let text = '';
  for (let i = 0; i < 6; i++) {
    const block = response.content[0];
    assert.ok(block?.type === 'text');
    const page = schema.parse(JSON.parse(block.text));
    text += page.excerpt;
    if (page.nextOffset === null) {
      assert.equal(page.continuation, null);
      break;
    }
    assert.ok(page.continuation);
    const { tool, arguments: input } = page.continuation;
    assert.equal(input.offset, text.length);
    const reader = built.mcpTools.find((t) => `mcp__atelier__${t.name}` === tool);
    assert.ok(reader);
    response = await reader.handler(input, {});
  }
  assert.equal(text, raw);
  assert.equal(dispatches, 1);
});

const identity = { server: 'data', tool: 'lookup', toolCallId: 'tool-call' };

test('MCP argument limit counts encoded UTF-8 bytes before approval or dispatch', async () => {
  const server = service('approval');
  for (const source of [{ kind: 'binding' }, { kind: 'external', shared: false }] as const) {
    const { host, approvals, events } = fixture(server);
    let checks = 0;
    const result = invokeCheckedMcp(
      { ...host, dispatchMcp: unexpected },
      {
        source,
        server,
        name: 'lookup',
        access: 'approval',
        args: { value: '界'.repeat(22_000) },
        toolCallId: 'tool-call',
        recheck: () => checks++,
      },
    );
    await assert.rejects(result, {
      code: 'MCP_ARGUMENTS_TOO_LARGE',
      status: 413,
      message: 'MCP 工具参数过大。',
    });
    assert.equal(checks, source.kind === 'binding' ? 1 : 0);
    assert.deepEqual(approvals, []);
    assert.deepEqual(events, []);
  }
});

test('main chat builds a ticketed native subagent draft without writing, executing or granting tools', async () => {
  const { host, approvals } = fixture(service('read'), 'readonly');
  host.run.prompt = '帮我创建一个子代理，负责审查 API';
  host.claimTool = (ticket) => (ticket === 'draft' ? { id: 'draft' } : undefined);
  host.getTool = (id) => ({
    id,
    sessionId: 'session',
    runId: 'run',
    status: 'running',
    name: 'mcp__atelier__preview_subagent',
    inputSummary: '',
    output: '',
    startedAt: '',
    endedAt: null,
  });
  const built = buildRunMcpTools(host);
  const tool = built.mcpTools.find((t) => t.name === 'preview_subagent');
  assert.ok(tool);
  assert.equal(tool.annotations?.readOnlyHint, true);
  const fields = {
    name: 'api-reviewer',
    description: '检查兼容性',
    instructions: '请列出调用方。',
    tools: ['Read', 'Edit'],
  };
  const parse = built.mcpInputs.get('mcp__atelier__preview_subagent');
  assert.ok(parse);
  assert.throws(() => parse({ ...fields, permissionMode: 'bypassPermissions' }));
  assert.equal((await tool.handler(fields, {})).isError, true);
  const result = await tool.handler({ ...fields, atelierTicket: 'draft' }, {});
  const content = result.content[0];
  assert.ok(content?.type === 'text');
  const response = z
    .object({ markdown: z.string(), previewOnly: z.literal(true), tools: z.array(z.string()) })
    .parse(JSON.parse(content.text));
  assert.match(response.markdown, /name: api-reviewer/);
  const large = await tool.handler(
    { ...fields, instructions: 'x'.repeat(32000), atelierTicket: 'draft' },
    {},
  );
  assert.equal(large.isError, true);
  assert.doesNotMatch(JSON.stringify(large.content), /x{100}/);
  assert.deepEqual(response.tools, ['Read']);
  assert.deepEqual(approvals, []);
  const getTool = host.getTool;
  host.getTool = (id) => ({ ...getTool(id), subagentId: 'nested' });
  assert.equal((await tool.handler({ ...fields, atelierTicket: 'draft' }, {})).isError, true);
  host.getTool = getTool;
  const scheduled = {
    ...host.run,
    scheduleMeta: {
      taskId: 'task',
      taskName: 'job',
      triggerKind: 'scheduled' as const,
      scheduledFor: '2026-12-31T00:00:00Z',
    },
  };
  assert.equal(
    buildRunMcpTools({ ...host, run: scheduled }).mcpInputs.has('mcp__atelier__preview_subagent'),
    false,
  );
  host.getCurrentRun = () => scheduled;
  assert.equal((await tool.handler({ ...fields, atelierTicket: 'draft' }, {})).isError, true);
  host.getCurrentRun = () => host.run;
  host.allowed = () => false;
  assert.equal((await tool.handler({ ...fields, atelierTicket: 'draft' }, {})).isError, true);
  assert.equal(
    buildRunMcpTools(host).mcpTools.some((t) => t.name === 'preview_subagent'),
    false,
  );
});

test('registration preserves ordering, descriptors and ticket rejection, and skips a stale grant definition', async () => {
  const server = service('read');
  server.allowedTools.unshift({ name: 'missing', access: 'read' });
  const { host, finished, toolWork, insertionWorkSizes } = fixture(server);
  const branch = new AbortController();
  host.branchSignal = (id) => {
    assert.equal(id, 'subagent');
    return branch.signal;
  };
  host.claimTool = (ticket, name, input) => {
    assert.equal(name, 'mcp__atelier__external_0_1_data_lookup');
    assert.deepEqual(input, { arguments: args });
    return ticket === 'ticket' ? { id: 'tool-call', subagentId: 'subagent' } : undefined;
  };
  const tools = buildRunMcpTools(host, async (_server, _cwd, _name, _args, _signal, beforeCall) => {
    assert.deepEqual([...toolWork.values()], ['subagent']);
    assert.notEqual(host.toolSignal(), host.signal);
    assert.ok(beforeCall);
    await beforeCall();
    return 'receipt';
  });
  assert.deepEqual(
    tools.mcpTools.map(({ name }) => name),
    [
      'request_clarification',
      'update_plan',
      'publish_artifact',
      'read_tool_output',
      'web_search',
      'web_fetch',
      'delete_file',
      'weather_lookup',
      'external_0_1_data_lookup',
      'preview_subagent',
      'render_ui',
      'open_git_ai_commit',
      'open_workbench_panel',
      'open_snippet_studio',
      'mcp_discover',
    ],
  );
  const external = tools.mcpTools.find(({ name }) => name === 'external_0_1_data_lookup');
  assert.equal(
    external?.description,
    'data/lookup — Look up a value.\nInput JSON Schema: {"type":"object"}',
  );
  assert.deepEqual(await invoke(tools, 'external_0_1_data_lookup', 'forged'), {
    isError: true,
    content: [{ type: 'text', text: '工具调用与已验证参数不匹配，操作未执行。' }],
  });
  assert.deepEqual(finished, []);
  assert.deepEqual(insertionWorkSizes, []);
  assert.deepEqual(await invoke(tools, 'external_0_1_data_lookup'), {
    content: [{ type: 'text', text: 'receipt' }],
  });
  assert.deepEqual(finished, [{ id: 'tool-call', ok: true, output: 'receipt' }]);
  assert.deepEqual(insertionWorkSizes, [0]);
});

for (const withBinding of [false, true]) {
  for (const phase of ['before approval', 'after approval', 'before dispatch'] as const) {
    test(`${withBinding ? 'bound' : 'external'} MCP rejects authorization drift ${phase}`, async () => {
      const server = service('approval');
      const { host, extensions, approvals, errors } = fixture(server, 'edit', withBinding);
      const name = withBinding ? 'skill_tool_0_lookup' : 'external_0_0_data_lookup';
      let dispatches = 0;
      let effects = 0;
      let workspaceChecks = 0;
      host.verifyDispatch = async () => {
        workspaceChecks++;
        host.verifyCurrent();
      };
      if (phase === 'after approval') {
        const approve = host.approve;
        host.approve = async (operation, signal) => {
          await approve(operation, signal);
          extensions.set(server.id, {
            ...server,
            allowedTools: [{ name: 'lookup', access: 'read' }],
          });
        };
      }
      const tools = buildRunMcpTools(
        host,
        async (_server, _cwd, _name, _args, _signal, beforeCall) => {
          dispatches++;
          extensions.set(server.id, { ...server, enabled: false });
          assert.ok(beforeCall);
          await beforeCall();
          effects++;
          return 'receipt';
        },
      );
      if (phase === 'before approval') extensions.set(server.id, { ...server, version: 2 });
      assert.equal((await invoke(tools, name)).isError, true);
      assert.equal(approvals.length, phase === 'before approval' ? 0 : 1);
      assert.equal(dispatches, phase === 'before dispatch' ? 1 : 0);
      assert.equal(workspaceChecks, phase === 'before dispatch' ? 2 : 1);
      if (!withBinding && phase !== 'before approval')
        assert.equal(approvals[0]?.requireManual, false);
      assert.equal(effects, 0);
      assert.equal(errors.length, 1);
      assert.ok(errors[0] instanceof AppError);
      assert.equal(errors[0].status, 403);
      assert.equal(errors[0].code, withBinding ? 'SKILL_TOOL_UNAVAILABLE' : 'MCP_TOOL_NOT_ALLOWED');
      assert.equal(
        errors[0].message,
        withBinding
          ? 'Skill 工具未授权、已变更或当前运行模式不可用。'
          : 'MCP 工具授权或配置已变更。',
      );
    });
  }
}

test('shared external MCP rejects readonly mode before approval, events or dispatch', async () => {
  const { host, approvals, events, errors } = fixture(service('read', true), 'readonly');
  const result = await invoke(buildRunMcpTools(host, unexpected), 'external_0_0_data_lookup');
  assert.equal(result.isError, true);
  assert.ok(errors[0] instanceof AppError);
  assert.equal(errors[0].code, 'MCP_TOOL_NOT_ALLOWED');
  assert.equal(errors[0].status, 403);
  assert.equal(errors[0].message, '此工具需要受控修改模式。');
  assert.deepEqual(approvals, []);
  assert.deepEqual(events, []);
});

for (const status of ['succeeded', 'failed', 'canceled'] as const) {
  test(`shared external MCP requests manual approval and records ${status}`, async () => {
    const server = service('read', true);
    const { host, cancellation, approvals, events } = fixture(server);
    const tools = buildRunMcpTools(
      host,
      async (selected, cwd, name, input, signal, beforeCall, _sessions, _screenshot, projectId) => {
        assert.equal(selected, server);
        assert.equal(cwd, workingDirectory);
        assert.equal(name, 'lookup');
        assert.deepEqual(input, args);
        assert.equal(projectId, host.projectId);
        assert.equal(approvals.length, 1);
        assert.deepEqual(events, [{ type: 'mcp.call_started', payload: identity }]);
        assert.ok(beforeCall);
        await beforeCall();
        if (status === 'failed') throw new AppError('MCP_TOOL_FAILED', 'fixture failure', 502);
        if (status === 'canceled') {
          cancellation.abort();
          assert.equal(signal.aborted, true);
        }
        return 'receipt';
      },
    );
    const result = await invoke(tools, 'external_0_0_data_lookup');
    assert.equal(Boolean(result.isError), status !== 'succeeded');
    assert.deepEqual(approvals, [
      {
        toolCallId: 'tool-call',
        kind: 'mcp',
        command: 'data/lookup\n' + JSON.stringify(args, null, 2),
        reason: '向 MCP 服务 data 发送参数并执行 lookup。',
        requireManual: true,
      },
    ]);
    const code =
      status === 'failed' ? 'MCP_TOOL_FAILED' : status === 'canceled' ? 'RUN_STOPPED' : undefined;
    assert.deepEqual(events, [
      { type: 'mcp.call_started', payload: identity },
      { type: 'mcp.call_finished', payload: { ...identity, status, ...(code && { code }) } },
    ]);
  });
}

for (const access of ['read', 'approval'] as const) {
  test(`bound MCP ${access} grants preserve approval format and binding guidance`, async () => {
    const { host, approvals, events } = fixture(
      service(access),
      access === 'read' ? 'readonly' : 'edit',
      true,
    );
    const tools = buildRunMcpTools(
      host,
      async (
        _server,
        _cwd,
        _name,
        _args,
        _signal,
        beforeCall,
        _sessions,
        _screenshot,
        projectId,
      ) => {
        assert.equal(projectId, undefined);
        assert.ok(beforeCall);
        await beforeCall();
        return 'receipt';
      },
    );
    assert.deepEqual(tools.bindingGuidance, ['forecast / lookup：调用 skill_tool_0_lookup。']);
    assert.deepEqual(await invoke(tools, 'skill_tool_0_lookup'), {
      content: [{ type: 'text', text: 'receipt' }],
    });
    assert.deepEqual(
      approvals,
      access === 'read'
        ? []
        : [
            {
              toolCallId: 'tool-call',
              kind: 'mcp',
              command: 'data/lookup\n' + JSON.stringify(args),
              reason: '向 data 发送参数并执行 lookup。',
            },
          ],
    );
    assert.deepEqual(events, []);
  });
}

test('read-only builtin MCP tools advertise readOnlyHint for concurrent execution', () => {
  const { host } = fixture(service('read'), 'edit', false);
  host.weatherEnabled = true;
  const { mcpTools } = buildRunMcpTools(host, unexpected);
  const byName = new Map(mcpTools.map((entry) => [entry.name, entry]));
  for (const name of ['web_search', 'web_fetch', 'read_tool_output', 'weather_lookup']) {
    const entry = byName.get(name);
    assert.ok(entry, `expected tool ${name} to be registered`);
    assert.equal(entry.annotations?.readOnlyHint, true, `expected ${name} to set readOnlyHint`);
  }
  for (const name of ['write_file', 'delete_file', 'update_plan', 'publish_artifact']) {
    const entry = byName.get(name);
    if (!entry) continue;
    assert.notEqual(
      entry.annotations?.readOnlyHint,
      true,
      `mutating tool ${name} must not advertise readOnlyHint`,
    );
  }
});

test('native mode trims duplicate web_fetch and gates schedule tools on demand, while compact mounts no MCP tools', () => {
  const { host } = fixture(service('read'), 'edit', false);
  host.native = true;
  host.run.prompt = 'Check git status and summarize the diff.';
  let existingSchedules = 0;
  host.schedules = {
    list: () => (existingSchedules ? ([{ id: 't1' }] as never) : []),
    get: unexpected as never,
    resolve: unexpected as never,
    create: unexpected as never,
    update: unexpected as never,
    remove: unexpected as never,
    trigger: unexpected as never,
    getRun: unexpected as never,
  };

  const codingTools = buildRunMcpTools(host, unexpected).mcpTools.map(({ name }) => name);
  assert.ok(codingTools.includes('web_search'));
  assert.ok(!codingTools.includes('web_fetch'), 'native mode reuses native WebFetch');
  assert.ok(
    !codingTools.includes('create_scheduled_task'),
    'native coding runs without schedules or schedule intent omit schedule tools',
  );

  host.run.prompt = '帮我创建一个每天 9 点运行单测的定时任务';
  const intentTools = buildRunMcpTools(host, unexpected).mcpTools.map(({ name }) => name);
  assert.ok(intentTools.includes('create_scheduled_task'));

  host.run.prompt = 'Check git status.';
  existingSchedules = 1;
  const projectScheduleTools = buildRunMcpTools(host, unexpected).mcpTools.map(({ name }) => name);
  assert.ok(projectScheduleTools.includes('list_scheduled_tasks'));

  host.run.purpose = 'compact';
  const compactResult = buildRunMcpTools(host, unexpected);
  assert.deepEqual(compactResult.mcpTools, []);
  assert.deepEqual(compactResult.mcpServers, {});
});
