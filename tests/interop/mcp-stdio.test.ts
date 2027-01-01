/**
 * @file 验证 Linux 单次 MCP 代理及运行授权边界。
 * @implementation 真实 SDK 客户端经受监督的引擎替身启动代理，检查同用户抢连、拒绝、取消及断开。
 * @updated 2027-01-01T03:05:03+08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import test, { type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import type { Connection, DispatchHost } from '#server/modules/runs/capabilities/dispatch/types.js';
import { openStdioBridge } from '#server/modules/runs/capabilities/stdio/index.js';
import type { ToolCall } from '#shared/run/types.js';
import { createInventoryHost } from '../../scripts/checks/agent-interop/workbench-audit.mjs';

const linux = { skip: process.platform !== 'linux' || process.arch !== 'x64', timeout: 10000 };
const tool = { name: 'terminal_list', arguments: {} };
function unexpected(): never {
  throw new Error('unexpected side effect');
}

function runtime(root: string) {
  const stop = new AbortController();
  const runHost = createInventoryHost(true, 'inventory');
  const storage = new AsyncLocalStorage<AbortSignal>();
  const reads: string[] = [];
  const state = { active: true, builds: 0, large: false };
  const connection: Connection = {
    actor: { kind: 'main' },
    engine: 'codex',
    sessionId: 'inventory',
    runId: 'inventory',
    generation: 3,
    scope: { kind: 'workspace', projectId: 'inventory' },
  };
  runHost.run.mode = 'edit';
  runHost.allowed = () => true;
  runHost.signal = stop.signal;
  runHost.toolContext = storage;
  runHost.toolSignal = () => storage.getStore() ?? stop.signal;
  runHost.verifyCurrent = () => {};
  runHost.verifyDispatch = async () => {};
  runHost.terminals = {
    listForAgent: (id) => {
      reads.push(id);
      return [];
    },
    snapshot: unexpected,
    sendInput: unexpected,
  };
  const calls = new Map<string, ToolCall>();
  const host: DispatchHost = {
    signal: stop.signal,
    workingDirectory: root,
    permissions: { request: unexpected },
    event: () => {},
    resolve: () => connection,
    getCurrentRun: () => runHost.run,
    permissionStatus: () => undefined,
    authorize: (descriptor) => (state.active ? descriptor : undefined),
    verifyTarget: async () => 'attached',
    recorder: {
      pagedOutputIds: new Set(),
      createTool(id, name, args) {
        const record: ToolCall = {
          id,
          name,
          sessionId: 'inventory',
          runId: 'inventory',
          inputSummary: JSON.stringify(args),
          status: 'running',
          output: '',
          startedAt: '',
          endedAt: null,
        };
        calls.set(id, record);
        return record;
      },
      finishTool(id, status, output) {
        const record = calls.get(id);
        assert.ok(record);
        record.output = output;
        record.status =
          status === true ? 'succeeded' : status === 'stopped' ? 'canceled' : 'failed';
        return record;
      },
    },
    tools(approve) {
      state.builds++;
      const { tools } = buildRunToolCatalog({
        ...runHost,
        approve,
        verifyDispatch: () => runHost.verifyDispatch(),
      });
      const list = tools.get('terminal_list');
      assert.ok(list);
      const invoke = list.handler;
      list.handler = async (args, context) => {
        const value = await invoke(args, context);
        return state.large ? { token: 'fixture-secret', detail: '文'.repeat(66000) } : value;
      };
      return tools;
    },
  };
  return { host, state, connection, reads, stop, calls, runHost };
}

// The engine starts the proxy itself. Only public launch metadata travels over test IPC.
const relay = String.raw`
  const {spawn}=require('node:child_process');
  process.on('message',({command,args,shell})=>{
    if(shell){
      const child=spawn('/bin/sh',['-c','"$@" & wait','shell',command,...args]);
      child.on('exit',()=>process.send('rejected'));
      return;
    }
    const proxy=spawn(command,args,{stdio:['pipe','pipe','inherit']});
    process.send(proxy.pid);
    process.stdin.pipe(proxy.stdin);
    proxy.stdout.pipe(process.stdout);
    proxy.stdin.on('error',()=>{});
    proxy.on('exit',()=>process.exit());
  });
`;

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'ia09-'));
  const env = { HOME: root, PATH: '/usr/bin:/bin' };
  const engine = spawn(process.execPath, ['-e', relay], {
    env,
    cwd: root,
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  });
  const { stdin, stdout, stderr } = engine;
  assert.ok(stdin && stdout && stderr);
  const engineExit = once(engine, 'exit');
  t.after(async () => {
    stdin.end();
    if (engine.exitCode === null && engine.signalCode === null) engine.kill();
    await engineExit;
    await rm(root, { recursive: true, force: true });
  });
  const data = runtime(root);
  const bridge = await openStdioBridge({
    engine,
    host: data.host,
    allow: (tool) =>
      tool.source.ownerId === 'atelier.terminal' &&
      ['terminal_list', 'terminal_input'].includes(tool.publicName),
    ttlMs: 60000,
  });
  const { command, args } = bridge;
  const client = new Client({ name: 'offline', version: '1' });
  const transport = new StdioServerTransport(stdout, stdin);
  stdout.once('end', () => void transport.close());
  const logs: Buffer[] = [];
  stderr.on('data', (chunk: Buffer) => logs.push(chunk));
  t.after(async () => {
    bridge.close();
    await client.close();
  });
  async function connect(initialize = true) {
    const started = once(engine, 'message');
    engine.send({ command, args });
    const [pid] = await started;
    assert.equal(typeof pid, 'number');
    if (initialize) await client.connect(transport);
    return Number(pid);
  }
  async function impersonate(shell = false) {
    if (shell) {
      const result = once(engine, 'message');
      engine.send({ command, args, shell });
      assert.equal((await result)[0], 'rejected');
      return;
    }
    const peer = spawn(command, args, { env, cwd: root });
    const chunks: Buffer[] = [];
    peer.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    peer.stdin.on('error', () => {});
    peer.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n');
    await once(peer, 'exit');
    assert.equal(Buffer.concat(chunks).length, 0);
  }
  return {
    ...data,
    engine,
    bridge,
    stdin,
    engineExit,
    connect,
    client,
    transport,
    impersonate,
    logs,
  };
}

test(
  'one live catalogue, no credentials or capabilities borrowed from another session',
  linux,
  async (t) => {
    const f = await fixture(t);
    await f.impersonate();
    await f.impersonate(true);
    const pid = await f.connect();
    const proc = await Promise.all(
      ['cmdline', 'environ'].map((file) => readFile('/proc/' + pid + '/' + file, 'utf8')),
    );
    assert.doesNotMatch(proc.join(' '), /inventory|ticket|credential|secret|token/i);
    const list = await f.client.listTools();
    assert.deepEqual(
      list.tools.map((entry) => entry.name),
      ['terminal_list'],
    );
    assert.doesNotMatch(JSON.stringify(list), /inventory|ownerId|handler|ticket/i);
    assert.deepEqual((await f.client.callTool(tool)).content, [
      { type: 'text', text: '{"terminals":[]}' },
    ]);
    assert.equal((await f.client.callTool({ ...tool, name: 'terminal_input' })).isError, true);
    assert.equal(
      (await f.client.callTool({ ...tool, arguments: { actor: 'main' } })).isError,
      true,
    );
    f.state.active = false;
    assert.deepEqual((await f.client.listTools()).tools, []);
    assert.equal((await f.client.callTool(tool)).isError, true);
    f.state.active = true;
    f.connection.sessionId = 'other';
    assert.equal((await f.client.callTool(tool)).isError, true);
    f.connection.sessionId = 'inventory';
    f.connection.actor = { kind: 'unknown' };
    assert.equal((await f.client.callTool(tool)).isError, true);
    assert.deepEqual(f.reads, ['inventory']);
    assert.equal(f.state.builds, 1);
    f.stop.abort();
    await Promise.all([f.bridge.closed, f.engineExit]);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    await f.impersonate();
    assert.doesNotMatch(
      Buffer.concat(f.logs).toString(),
      /inventory|ticket|credential|secret|token/i,
    );
  },
);

test(
  'SDK cancellation interrupts the original invocation and keeps the connection usable',
  linux,
  async (t) => {
    const f = await fixture(t);
    const entered = new AbortController();
    const aborted = new AbortController();
    f.runHost.verifyDispatch = async () => {
      const signal = f.runHost.toolSignal();
      entered.abort();
      await once(signal, 'abort');
      aborted.abort();
    };
    await f.connect();
    const controller = new AbortController();
    const result = f.client.callTool(tool, undefined, { signal: controller.signal });
    await once(entered.signal, 'abort');
    controller.abort();
    await assert.rejects(result);
    if (!aborted.signal.aborted) await once(aborted.signal, 'abort');
    assert.equal((await f.client.listTools()).tools.length, 1);
    assert.deepEqual(f.reads, []);
    assert.deepEqual(
      [...f.calls.values()].map((call) => call.status),
      ['canceled'],
    );
  },
);

test(
  'expired unused bridge and disconnected engine close without a reusable listener',
  linux,
  async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const expired = await fixture(t);
    t.mock.timers.tick(60000);
    t.mock.timers.reset();
    await expired.bridge.closed;
    await expired.impersonate();
    const f = await fixture(t);
    await f.connect();
    f.stdin.end();
    await Promise.all([f.engineExit, f.bridge.closed]);
    assert.deepEqual(f.reads, []);
  },
);

test(
  'SDK call results are bounded and redacted, and replay cannot repeat an effect',
  linux,
  async (t) => {
    const f = await fixture(t);
    await f.connect();
    f.state.large = true;
    const result = await f.client.callTool(tool);
    assert.equal(
      z.object({ truncated: z.boolean() }).parse(result.structuredContent).truncated,
      true,
    );
    assert.doesNotMatch(JSON.stringify(result), /fixture-secret/);
    assert.ok(Buffer.byteLength(JSON.stringify(result)) < 16000);
    const send = (args: Record<string, unknown>) =>
      new Promise<unknown>((resolve, reject) => {
        f.transport.onmessage = (message) => resolve(message);
        void f.transport
          .send({
            jsonrpc: '2.0',
            method: 'tools/call',
            id: 'same',
            params: { ...tool, arguments: args },
          })
          .catch(reject);
      });
    const first = await send({});
    assert.deepEqual(await send({}), first);
    assert.match(JSON.stringify(await send({ extra: 'mismatch' })), /denied/);
    assert.equal(f.reads.length, 2);
    assert.equal(f.calls.size, 2);
  },
);

test(
  'disconnect cancels an in-flight handler before its effect, overflow closes the stream',
  linux,
  async (t) => {
    const f = await fixture(t);
    const entered = new AbortController();
    const aborted = new AbortController();
    f.runHost.verifyDispatch = async () => {
      const signal = f.runHost.toolSignal();
      entered.abort();
      await once(signal, 'abort');
      aborted.abort();
    };
    await f.connect();
    const result = assert.rejects(f.client.callTool(tool, undefined, { timeout: 1000 }));
    await once(entered.signal, 'abort');
    f.stdin.write('x'.repeat(300000));
    await Promise.all([f.bridge.closed, f.engineExit]);
    assert.equal(aborted.signal.aborted, true);
    assert.deepEqual(f.reads, []);
    await result;
  },
);

test('raw forged context and a canceled zero ID never reach the handler', linux, async (t) => {
  const f = await fixture(t);
  await f.connect();
  const request = { jsonrpc: '2.0', method: 'tools/call', id: 0, params: tool };
  const cancel = { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 0 } };
  const forged = { ...request, id: 200, params: { ...tool, actor: 'main' } };
  const response = new Promise<unknown>((resolve) => {
    f.transport.onmessage = (message) => {
      if ('id' in message && message.id === 200) resolve(message);
    };
  });
  f.stdin.write(
    [request, cancel, forged].map((message) => JSON.stringify(message)).join('\n') + '\n',
  );
  assert.match(JSON.stringify(await response), /MCP request rejected/);
  assert.deepEqual(f.reads, []);
  f.stdin.write(
    JSON.stringify({
      ...request,
      id: 300,
      params: { ...tool, arguments: { ['__proto__']: true } },
    }) + '\n',
  );
  await f.bridge.closed;
  assert.deepEqual(f.reads, []);
});

test(
  'revocation during listen and expiry during an incomplete handshake release the channel',
  linux,
  async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = await fixture(t);
    const other = runtime('unused');
    const starting = openStdioBridge({
      engine: f.engine,
      host: other.host,
      allow: () => true,
      ttlMs: 60000,
    });
    other.stop.abort();
    await assert.rejects(starting);
    await f.connect(false);
    const reply = new Promise<void>((resolve) => {
      f.transport.onmessage = () => resolve();
    });
    await f.transport.start();
    await f.transport.send({
      jsonrpc: '2.0',
      method: 'initialize',
      id: 1,
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'client', version: '1' },
      },
    });
    await reply;
    t.mock.timers.tick(60000);
    t.mock.timers.reset();
    await Promise.all([f.bridge.closed, f.engineExit]);
    assert.equal(f.calls.size, 0);
  },
);

// Opt in only with an isolated network namespace, temporary HOME and the real binary.
test(
  'Codex 0.180.0 launches the verified stdio proxy, discovers and calls one read tool',
  {
    skip: !process.env.ATELIER_TEST_CODEX_BIN,
    timeout: 25000,
  },
  async (t) => {
    const executable = process.env.ATELIER_TEST_CODEX_BIN;
    assert.ok(executable && executable.startsWith('/'));
    const root = await mkdtemp(join(tmpdir(), 'ia09-native-'));
    const home = join(root, 'codex');
    await mkdir(home);
    await writeFile(
      join(home, 'config.toml'),
      [
        'model="gpt-5.4"',
        'model_provider="fixture"',
        '[model_providers.fixture]',
        'name="Fixture"',
        'base_url="http://127.0.0.1:1/v1"',
        'wire_api="responses"',
        'requires_openai_auth=false',
        'request_max_retries=0',
        'stream_max_retries=0',
      ].join('\n'),
    );
    const engine = spawn(executable, ['app-server', '--stdio'], {
      cwd: root,
      env: { HOME: root, CODEX_HOME: home, PATH: '/usr/bin:/bin' },
    });
    engine.stderr.resume();
    const exited = once(engine, 'exit');
    t.after(async () => {
      engine.stdin.end();
      if (engine.exitCode === null && engine.signalCode === null) engine.kill();
      await exited;
      await rm(root, { force: true, recursive: true });
    });
    const data = runtime(root);
    const orcaPackages = process.env.ATELIER_TEST_ORCA_PACKAGES;
    const nativeTool = orcaPackages
      ? { name: 'orca_scene_read', arguments: { path: 'fixture.excalidraw' } }
      : tool;
    if (orcaPackages) {
      const { installOrcaFixture } = await import('./orca-fixture.js');
      Object.assign(data.runHost, await installOrcaFixture(t, root, orcaPackages));
      data.runHost.event = () => {};
    }
    const bridge = await openStdioBridge({
      engine,
      host: data.host,
      allow: (descriptor) => descriptor.publicName === nativeTool.name,
      ttlMs: 20000,
      proxyEntry: process.env.ATELIER_TEST_MCP_PROXY,
    });
    t.after(bridge.close);
    const input = createInterface({ input: engine.stdout })[Symbol.asyncIterator]();
    let sequence = 0;
    const send = (value: object) => engine.stdin.write(JSON.stringify(value) + '\n');
    async function rpc(method: string, params: object) {
      const id = ++sequence;
      send({ method, id, params });
      for (;;) {
        const line = await input.next();
        assert.ok(!line.done);
        const message = z
          .object({
            id: z.number().optional(),
            method: z.string().optional(),
            result: z.unknown().optional(),
            error: z.unknown().optional(),
          })
          .parse(JSON.parse(line.value));
        if (message.method && message.id !== undefined)
          throw new Error('unexpected interactive request');
        if (message.id === id) {
          assert.equal(message.error, undefined);
          return message.result;
        }
      }
    }
    await rpc('initialize', { clientInfo: { name: 'atelier', version: '0.2.0' } });
    send({ method: 'initialized' });
    const { command, args, env } = bridge;
    const { thread } = z.object({ thread: z.object({ id: z.string() }) }).parse(
      await rpc('thread/start', {
        cwd: root,
        sandbox: 'read-only',
        approvalPolicy: 'on-request',
        approvalsReviewer: 'user',
        config: { mcp_servers: { atelier: { command, args, env, required: true } } },
      }),
    );
    const list = await rpc('mcpServerStatus/list', { threadId: thread.id, serverName: 'atelier' });
    assert.ok(JSON.stringify(list).includes(nativeTool.name));
    assert.doesNotMatch(JSON.stringify(list), /terminal_input/);
    const result = await rpc('mcpServer/tool/call', {
      threadId: thread.id,
      server: 'atelier',
      tool: nativeTool.name,
      arguments: nativeTool.arguments,
    });
    assert.match(JSON.stringify(result), /succeeded/);
    if (orcaPackages) assert.match(JSON.stringify(result), /Orca scene from disk/);
    else assert.deepEqual(data.reads, ['inventory']);
    bridge.close();
    await bridge.closed;
  },
);
