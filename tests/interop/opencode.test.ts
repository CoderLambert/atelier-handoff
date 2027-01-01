/**
 * @file 验证 OpenCode 的离线探测、原生会话、流式消息及停止确认。
 * @implementation 受控替身覆盖握手和错误。断言探测会话清理、恢复与权限隔离。
 * @updated 2027-01-01T16:40:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  createOpenCodeFactory,
  inspectOpenCode,
} from '#server/modules/runs/engines/opencode/index.js';
import type { EngineContext } from '#server/modules/runs/engines/router/types.js';
import { engineEventSchema, type EngineEvent } from '#shared/sessions/interop/index.js';
import { createInventoryHost } from '../../scripts/checks/agent-interop/workbench-audit.mjs';

const linux = { skip: process.platform !== 'linux' || process.arch !== 'x64', timeout: 20000 };
function unexpected(): never {
  throw new Error('unexpected tool');
}
async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'opencode-session-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const executable = join(home, 'cli');
  const { run } = createInventoryHost(true, 'inventory');
  run.config.model = 'loopback/fixture';
  const stop = new AbortController();
  const { signal } = stop;
  const context: EngineContext = {
    run,
    signal,
    workingDirectory: join(home, 'unused'),
    binding: {
      engine: 'opencode',
      profileId: 'opencode',
      sessionId: run.sessionId,
      generation: 1,
      nativeSessionId: null,
      scope: { kind: 'workspace', projectId: 'inventory' },
    },
    verifyCurrent() {
      signal.throwIfAborted();
    },
    async verifyDispatch() {
      signal.throwIfAborted();
    },
    toolHost: unexpected,
    host: {
      signal,
      workingDirectory: home,
      permissions: { request: unexpected },
      getCurrentRun: () => run,
      event: unexpected,
      permissionStatus: unexpected,
      recorder: { pagedOutputIds: new Set(), createTool: unexpected, finishTool: unexpected },
    },
  };
  const options = { executable, home };
  const open = createOpenCodeFactory(options);
  async function turn(text: string, cancel = false) {
    const session = await open(context);
    context.binding = { ...session.binding, generation: session.binding.generation + 1 };
    const events: EngineEvent['payload'][] = [];
    try {
      for await (const raw of session.run(
        run.id,
        { type: 'start', text, messageId: 'input', model: run.config.model },
        signal,
      )) {
        const { seq, payload } = engineEventSchema.parse(raw);
        assert.equal(seq, events.length + 1);
        events.push(payload);
        if (cancel && payload.type === 'message.delta') stop.abort();
      }
    } finally {
      await session.close();
    }
    return events;
  }
  return { options, context, turn, open };
}
const fake = String.raw`
const {createInterface}=require('node:readline');
const {writeFileSync}=require('node:fs');
const assert=require('node:assert/strict');
assert.deepEqual(process.argv.slice(2),['acp']);
assert.equal(process.env.OPENCODE_DISABLE_PROJECT_CONFIG,'1');
assert.deepEqual(JSON.parse(process.env.OPENCODE_CONFIG_CONTENT).permissions,[{action:'*',resource:'*',effect:'deny'}]);
const options=m=>({configOptions:[{id:'model',type:'select',name:'Model',currentValue:m,options:[{name:'fixture',value:'loopback/fixture'}]}]});
const send=data=>console.log(JSON.stringify({jsonrpc:'2.0',...data}));
let prompt;
createInterface({input:process.stdin}).on('line',line=>{
 const {id,method,params}=JSON.parse(line);
 const reply=result=>send({id,result});
 const update=(sessionId,text)=>send({method:'session/update',params:{sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});
 switch(method){
 case 'initialize':return reply({protocolVersion:1,agentInfo:{name:'OpenCode',version:'2.6.7'},agentCapabilities:{sessionCapabilities:{resume:{},list:{},delete:{}}},authMethods:[]});
 case 'session/new':
  assert.deepEqual(params.mcpServers,[]);
  return reply({sessionId:'owned',...options('loopback/default')});
 case 'session/delete':
  writeFileSync(process.env.HOME+'/deleted',params.sessionId);
  return reply({});
 case 'session/list':return reply({sessions:[{sessionId:'owned',cwd:process.cwd()}]});
 case 'session/resume':assert.equal(params.sessionId,'owned');update('owned','replay');return reply(options('loopback/fixture'));
 case 'session/set_config_option':assert.equal(params.value,'loopback/fixture');return reply(options(params.value));
 case 'session/prompt':
  prompt=id;
  update('other','foreign');
  update('owned','hello');
  if(params.prompt[0].text==='wait')return;
  return reply({stopReason:'end_turn'});
 case 'session/cancel':return send({id:prompt,result:{stopReason:'cancelled'}});
 default:throw new Error(method);
 }
});
`;
async function prepare(t: TestContext) {
  const f = await fixture(t);
  await writeFile(f.options.executable, '#!' + process.execPath + '\n' + fake, { mode: 0o700 });
  return f;
}
test(
  'OpenCode deletes only its probe session and refuses local plugin configuration',
  linux,
  async (t) => {
    const { options, context } = await prepare(t);
    const probe = await inspectOpenCode(options, context.signal);
    assert.deepEqual(probe.models, ['loopback/fixture']);
    assert.equal(await readFile(join(options.home, 'deleted'), 'utf8'), 'owned');
    await mkdir(join(options.home, '.config/opencode/plugins'), { recursive: true });
    assert.equal((await inspectOpenCode(options, context.signal)).reason, 'unsafe_profile');
  },
);
test(
  'OpenCode streams only current text, resumes the bound session and confirms cancellation',
  linux,
  async (t) => {
    const { turn, context } = await prepare(t);
    const result = await turn('start');
    assert.deepEqual(
      result.map((x) => x.type),
      ['started', 'message.delta', 'finished'],
    );
    assert.equal(context.binding.nativeSessionId, 'owned');
    const stopped = await turn('wait', true);
    assert.deepEqual(
      stopped.map((x) => (x.type === 'message.delta' ? x.text : x.type)),
      ['started', 'hello', 'finished'],
    );
    assert.deepEqual(stopped.at(-1), { type: 'finished', status: 'stopped' });
  },
);
test('OpenCode refuses stale sessions, command syntax and write access', linux, async (t) => {
  const { turn, context, open } = await prepare(t);
  context.binding.nativeSessionId = 'wrong';
  await assert.rejects(open(context), /session_mismatch/);
  context.binding.nativeSessionId = null;
  await assert.rejects(turn('/init'), /invalid_input/);
  context.run.mode = 'edit';
  await assert.rejects(open(context), /unsafe_policy/);
});
