/**
 * @file 验证 ACP v1 握手、单轮请求隔离与 Copilot 受控工具可见性。
 * @implementation 用隔离的 CLI 替身和真实代理验证恢复、拒绝、撤权与取消。显式启用的 CLI 场景仅使用本地响应。
 * @updated 2027-01-01T03:05:05+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir, networkInterfaces } from 'node:os';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { z } from 'zod';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  createAcpFactory,
  inspectAcp,
  acpProfileId,
} from '#server/modules/runs/engines/acp/index.js';
import type { EngineContext, EngineSession } from '#server/modules/runs/engines/router/types.js';
import type { DispatchHost } from '#server/modules/runs/capabilities/dispatch/types.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createLspManager, createTypeScriptServerAdapter } from '#server/modules/lsp/index.js';
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import type { EngineEvent } from '#shared/sessions/interop/index.js';
import type { ToolCall } from '#shared/run/types.js';
import { createInventoryHost } from '../../scripts/checks/agent-interop/workbench-audit.mjs';

const linux = { skip: process.platform !== 'linux' || process.arch !== 'x64', timeout: 15000 };
const name = 'lsp_diagnostics';
function unexpected(): never {
  throw new Error('unexpected effect');
}

async function fixture(t: TestContext, scenario = 'ok') {
  const home = await mkdtemp(join(tmpdir(), 'acp-home-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const workingDirectory = join(home, 'project');
  await mkdir(workingDirectory);
  const executable = join(home, 'agent.cjs');
  await writeFile(
    executable,
    '#!' + process.execPath + '\nconst scenario=' + JSON.stringify(scenario) + ';\n' + fake,
    { mode: 0o700 },
  );
  const inventory = createInventoryHost(true, 'inventory');
  const { run } = inventory;
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const lsp = createLspManager({
    resolveProjectRoot: (id) => (id === 'inventory' ? workingDirectory : null),
    adapters: [createTypeScriptServerAdapter()],
  });
  t.after(() => lsp.disposeAll());
  run.config.model = 'fixture';
  const stop = new AbortController();
  const signal = stop.signal;
  const state = { active: true, reads: 0 };
  const calls = new Map<string, ToolCall>();
  const context: EngineContext = {
    binding: {
      sessionId: run.sessionId,
      engine: 'acp',
      generation: 2,
      profileId: acpProfileId,
      nativeSessionId: null,
      scope: { kind: 'workspace', projectId: 'inventory' },
    },
    run,
    workingDirectory,
    signal,
    verifyCurrent() {
      signal.throwIfAborted();
    },
    async verifyDispatch() {
      signal.throwIfAborted();
    },
    toolHost: (approve) => ({
      ...inventory,
      approve,
      signal,
      lsp,
      workingDirectory,
      toolContext,
      toolSignal: () => toolContext.getStore() ?? signal,
      allowed: (c) => c === 'read',
      verifyCurrent: context.verifyCurrent,
      verifyDispatch: context.verifyDispatch,
    }),
    host: {
      signal,
      workingDirectory,
      permissions: { request: unexpected },
      getCurrentRun: () => run,
      event: () => {},
      permissionStatus: () => undefined,
      recorder: {
        pagedOutputIds: new Set(),
        createTool(id, name) {
          const item: ToolCall = {
            id,
            name,
            runId: run.id,
            sessionId: run.sessionId,
            inputSummary: '',
            output: '',
            status: 'running',
            startedAt: '',
            endedAt: null,
          };
          calls.set(id, item);
          return item;
        },
        finishTool(id, ok, output) {
          const item = calls.get(id);
          assert.ok(item);
          item.status = ok === true ? 'succeeded' : 'failed';
          item.output = output;
          return item;
        },
      },
    },
  };
  function createDispatchHost({ host, binding: owner }: EngineContext): DispatchHost {
    return {
      ...host,
      resolve: () => ({
        engine: owner.engine,
        actor: { kind: 'main' },
        scope: owner.scope,
        sessionId: owner.sessionId,
        runId: run.id,
        generation: owner.generation,
      }),
      tools(approve) {
        const { tools } = buildRunToolCatalog(context.toolHost(approve));
        const tool = tools.get(name);
        assert.ok(tool);
        const invoke = tool.handler;
        tool.handler = async (args, ctx) => {
          state.reads++;
          return invoke(args, ctx);
        };
        return tools;
      },
      authorize: (tool) => (state.active ? tool : undefined),
      verifyTarget: async () => 'workspace',
    };
  }
  const options = { home, executable, createDispatchHost, timeoutMs: 4000 };
  return { context, options, state, stop, calls };
}

const fake = String.raw`
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const send=frame=>console.log(JSON.stringify({jsonrpc:'2.0',...frame}))
const sessionId='native'
const configOptions=[
 {id:'mode',type:'select',currentValue:scenario==='auto'?'autopilot':'https://agentclientprotocol.com/protocol/session-modes#agent'},
 {id:'allow_all',currentValue:scenario==='unsafe'?'on':'off',type:'select'},
 {id:'model',category:'model',type:'select',currentValue:'fixture',options:[{value:'fixture'}]}]
const update=(data,id=sessionId)=>send({method:'session/update',params:{sessionId:id,update:data}})
const text=(text,id)=>update({sessionUpdate:'agent_message_chunk',content:{type:'text',text}},id)
let prompt,proxy
const pending={toolCallId:'item',kind:'other',status:'pending',title:'atelier-lsp_diagnostics',rawInput:{}}
createInterface({input:process.stdin}).on('line',line=>{
 const {method,params,id,result,error}=JSON.parse(line)
 const reply=result=>send({id,result})
 const reject=code=>send({id,error:{code,message:'private data'}})
 if(method==='initialize'){
  if(params.clientCapabilities?.fs||params.clientCapabilities?.terminal)process.exit(1)
  if(scenario==='hang')return
  return reply({protocolVersion:1,agentInfo:{name:'Copilot',version:scenario==='old'?'0':'1.0.129'},
  agentCapabilities:{loadSession:scenario!=='fresh',sessionCapabilities:{list:{},close:{}}},
  _meta:{'github.com/copilot':{approveReadOnlyShellCommands:false}}})
 }
 if(method==='session/list')return reply({sessions:[{sessionId,cwd:scenario==='other'?'/other':process.cwd()}]})
 if(method==='session/close')return reply({})
 if(method==='session/new'||method==='session/load'){
  if(scenario==='auth')return reject(-32000)
  if(scenario==='reject')return reject(-32602)
  if(method==='session/load')text('history')
  const m=params.mcpServers[0]
  if(m&&scenario!=='ignored'){
    if(m.env.length||m.name!=='atelier'||params.cwd!==process.cwd())process.exit(1)
    proxy=spawn(m.command,m.args,{stdio:['pipe','pipe','ignore']})
    const write=msg=>proxy.stdin.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n')
    write({id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'fixture',version:'1'}}})
    createInterface({input:proxy.stdout}).on('line',data=>{
      const frame=JSON.parse(data)
      if(frame.id===1){write({method:'notifications/initialized'});write({method:'tools/list',id:2})}
      if(frame.id===2 && frame.result.tools[0]?.name!=='lsp_diagnostics')process.exit(1)
    })
  }
  return reply({...(method==='session/new'?{sessionId}:{}),configOptions})
 }
 if(method==='session/prompt'){
  if(scenario==='crash')process.exit(2)
  prompt=id
  text('wrong','foreign')
  text('hello')
  if(scenario==='cancel'||scenario==='silent')return
  send({id:88,method:'terminal/create',params:{sessionId,command:'false'}})
  return
 }
 if(method==='session/cancel'){
   if(scenario!=='silent')send({id:prompt,result:{stopReason:'cancelled'}})
   return
 }
 if(id===88){
  if(error?.code!==-32601)process.exit(1)
  update({sessionUpdate:'tool_call',...pending})
  send({method:'session/request_permission',id:89,params:{sessionId,toolCall:{...pending,title:'lsp_diagnostics',rawInput:scenario==='mismatch'?{x:true}:{}},options:[
  {optionId:'allow_always',name:'Always',kind:'allow_always'},{optionId:'allow_once',name:'Once',kind:'allow_once'},{optionId:'reject_once',name:'Deny',kind:'reject_once'}]}})
 }
 if(id===89){
   text(result.outcome.optionId||result.outcome.outcome)
   update({sessionUpdate:'tool_call_update',toolCallId:'item',status:'completed'})
   send({id:prompt,result:{stopReason:'end_turn'}})
 }
}).on('close',()=>proxy?.stdin.end())
`;

async function collect(
  session: EngineSession,
  context: EngineContext,
  onApproval = () => {},
  onDelta = () => {},
) {
  const events: EngineEvent[] = [];
  try {
    for await (const event of session.run(
      context.run.id,
      { type: 'start', messageId: 'input', text: 'hello', model: context.run.config.model },
      context.signal,
    )) {
      const { payload } = event;
      events.push(event);
      if (payload.type === 'message.delta') onDelta();
      if (payload.type === 'approval.request') {
        const reply = {
          sessionId: event.sessionId,
          runId: event.runId,
          generation: event.generation,
          turnId: event.turnId,
          itemId: payload.itemId,
          origin: payload.origin,
          requestId: payload.requestId,
          decision: 'allow' as const,
        };
        assert.equal(session.prepareApproval?.(payload), 'mcp');
        assert.equal(session.reply({ ...reply, generation: 0 }), false);
        onApproval();
        session.reply(reply);
        assert.equal(session.reply(reply), false);
      }
    }
  } finally {
    await session.close();
  }
  assert.deepEqual(
    events.map((e) => e.seq),
    events.map((_, i) => i + 1),
  );
  return events.map((e) => e.payload);
}

test(
  'ACP probe filters version, unsafe permissions, missing CLI, auth and timeout',
  linux,
  async (t) => {
    const { options } = await fixture(t);
    const info = await inspectAcp(options);
    assert.equal(info.available, true);
    assert.deepEqual(info.models, ['fixture']);
    assert.deepEqual(info.approvalModes, ['readonly']);
    assert.deepEqual(info.tools, [name]);
    assert.equal(
      (await inspectAcp({ ...options, executable: join(options.home, 'missing') })).reason,
      'missing_cli',
    );
    for (const [scenario, expected] of Object.entries({
      auth: 'login_required',
      old: 'unsupported_version',
      unsafe: 'unsafe_policy',
      auto: 'unsafe_policy',
      hang: 'request_timeout',
    })) {
      const f = await fixture(t, scenario);
      const result = await inspectAcp({
        ...f.options,
        timeoutMs: scenario === 'hang' ? 150 : 4000,
      });
      assert.equal(result.reason, expected);
      assert.deepEqual(result.tools, []);
    }
  },
);

test(
  'ACP only restores a listed session in the bound workspace and never falls back',
  linux,
  async (t) => {
    for (const [scenario, reason] of Object.entries({
      fresh: 'resume_unsupported',
      other: 'session_mismatch',
      reject: 'mcp_rejected',
    })) {
      const { context, options } = await fixture(t, scenario);
      context.binding.nativeSessionId = 'native';
      await assert.rejects(createAcpFactory(options)(context), new RegExp(reason));
    }
    const { context, options } = await fixture(t, 'fresh');
    const session = await createAcpFactory(options)(context);
    assert.equal(session.capabilities.resume, false);
    assert.equal(session.binding.nativeSessionId, 'native');
    await session.close();
    const ignored = await fixture(t, 'ignored');
    await assert.rejects(
      createAcpFactory({ ...ignored.options, timeoutMs: 600 })(ignored.context),
      /mcp_unavailable/,
    );
    const mismatch = await fixture(t);
    mismatch.context.run.config.model = 'auto';
    await assert.rejects(createAcpFactory(mismatch.options)(mismatch.context), /model_unavailable/);
    context.run.mode = 'edit';
    await assert.rejects(createAcpFactory(options)(context), /unsafe_policy/);
  },
);

test(
  'ACP ignores replay, rejects unknown requests and never selects always or a revoked grant',
  linux,
  async (t) => {
    for (const scenario of ['ok', 'revoked', 'mismatch']) {
      const { context, options, state } = await fixture(t, scenario);
      context.binding.nativeSessionId = 'native';
      const session = await createAcpFactory(options)(context);
      const events = await collect(session, context, () => {
        state.active = scenario !== 'revoked';
      });
      assert.deepEqual(
        events.flatMap((e) => (e.type === 'message.delta' ? [e.text] : [])),
        ['hello', scenario === 'ok' ? 'allow_once' : 'cancelled'],
      );
      assert.equal(
        events.some((e) => e.type === 'approval.request'),
        scenario !== 'mismatch',
      );
      if (scenario !== 'ok')
        assert.ok(events.some((e) => e.type === 'operation.finished' && e.status === 'denied'));
      assert.deepEqual(events.at(-1), { type: 'finished', status: 'completed' });
    }
  },
);

test(
  'ACP waits for cancellation acknowledgement and distinguishes process failure',
  linux,
  async (t) => {
    for (const scenario of ['cancel', 'crash', 'silent']) {
      const { options, context, stop } = await fixture(t, scenario);
      const session = await createAcpFactory(options)(context);
      const events = await collect(session, context, undefined, () => stop.abort());
      const terminal = events.at(-1);
      assert.ok(terminal?.type === 'finished');
      assert.equal(terminal.status, scenario === 'cancel' ? 'stopped' : 'interrupted');
    }
  },
);
const cli = process.env.ATELIER_TEST_ACP_BIN;
if (cli)
  test(
    'Copilot 1.0.129 negotiated ACP v1, isolated model sees only the controlled tool, reload and cancel',
    { timeout: 30000 },
    async (t) => {
      assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
      const { options, context, state, stop, calls } = await fixture(t);
      await writeFile(
        join(context.workingDirectory, 'tsconfig.json'),
        '{"compilerOptions":{"strict":true}}',
      );
      await writeFile(
        join(context.workingDirectory, 'file.ts'),
        'export const broken: number = "oops";',
      );
      const names: string[][] = [];
      let cancelling = false;
      const server = createServer((req, res) => {
        req.setEncoding('utf8');
        let raw = '';
        req.on('data', (part: string) => {
          raw += part;
        });
        req.on('end', () => {
          const data = z
            .object({
              model: z.literal('fixture'),
              tools: z.array(z.object({ function: z.object({ name: z.string() }) })),
              messages: z.array(z.object({ role: z.string() })),
            })
            .parse(JSON.parse(raw));
          names.push(data.tools.map((t) => t.function.name));
          const toolCount = data.messages.filter((m) => m.role === 'tool').length;
          const call = !cancelling && toolCount < 2;
          const native = toolCount === 0;
          if (!cancelling && toolCount === 1) assert.match(raw, /Tool 'bash' does not exist/u);
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          const delta = call
            ? {
                role: 'assistant',
                tool_calls: [
                  {
                    index: 0,
                    id: native ? 'call_shell' : 'call_diag',
                    type: 'function',
                    function: native
                      ? {
                          name: 'bash',
                          arguments: JSON.stringify({ command: 'printf ACP_NATIVE_GUARD' }),
                        }
                      : {
                          name: 'atelier-lsp_diagnostics',
                          arguments: JSON.stringify({ path: 'file.ts', waitMs: 8000 }),
                        },
                  },
                ],
              }
            : { role: 'assistant', content: cancelling ? 'STOP' : 'LOCAL' };
          const frame = (delta: object, finish_reason: string | null) =>
            'data: ' +
            JSON.stringify({
              id: 'chatcmpl-x',
              object: 'chat.completion.chunk',
              model: 'fixture',
              created: 12345,
              choices: [{ index: 0, delta, finish_reason }],
            }) +
            '\n\n';
          res.write(frame(delta, null));
          if (!cancelling) res.end(frame({}, call ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n');
        });
      });
      server.listen(0, '127.0.0.1');
      t.after(() => {
        server.closeAllConnections();
        server.close();
      });
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const opts = { ...options, executable: cli, timeoutMs: 10000 };
      const unauthenticated = await inspectAcp(opts);
      assert.equal(unauthenticated.reason, 'login_required');
      const local = { ...opts, localProvider: { port: address.port, model: 'fixture' } };
      const profile = await inspectAcp(local);
      t.diagnostic(JSON.stringify({ unauthenticated: unauthenticated.reason, profile }));
      assert.equal(profile.available, true);
      assert.deepEqual(profile.models, ['fixture']);
      const open = createAcpFactory(local);
      const first = await open(context);
      const events = await collect(first, context);
      t.diagnostic(JSON.stringify({ names, events, reads: state.reads }));
      assert.ok(events.some((e) => e.type === 'warning' && e.message === 'acp_unsupported_tool'));
      assert.equal(state.reads, 1);
      assert.equal(calls.size, 1);
      const output = [...calls.values()][0]?.output ?? '';
      assert.match(output, /2322/u);
      t.diagnostic('TS7 reported TS2322 through tools/call');
      assert.equal(events.filter((e) => e.type === 'approval.request').length, 1);
      assert.ok(events.some((e) => e.type === 'message.delta' && e.text === 'LOCAL'));
      assert.deepEqual(events.at(-1), { type: 'finished', status: 'completed' });
      context.binding.nativeSessionId = first.binding.nativeSessionId;
      context.binding.generation++;
      cancelling = true;
      const restored = await open(context);
      assert.equal(restored.binding.nativeSessionId, first.binding.nativeSessionId);
      const last = await collect(restored, context, undefined, () => stop.abort());
      t.diagnostic(JSON.stringify({ restored: true, last }));
      assert.deepEqual(
        last.filter((e) => e.type === 'message.delta').map((e) => e.text),
        ['STOP'],
      );
      assert.deepEqual(last.at(-1), { type: 'finished', status: 'stopped' });
      assert.ok(names.length >= 4);
      for (const tools of names) assert.deepEqual(tools, ['atelier-lsp_diagnostics']);
    },
  );
