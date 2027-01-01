/**
 * @file 验证 Codex 进程会话、流式回执、原生审批和重连边界。
 * @implementation 使用临时 HOME、进程级协议替身和显式启用的回环 Responses 测试，检查文件路径漂移时的审批撤销。
 * @updated 2027-01-01T20:20:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { openCodexSession } from '#server/modules/runs/engines/codex/index.js';
import { engineEventSchema, type EngineEvent } from '#shared/sessions/interop/index.js';

const binding = {
  sessionId: 'A',
  generation: 1,
  scope: { kind: 'workspace', projectId: 'p' },
  engine: 'codex',
  nativeSessionId: null,
} as const;
const input = { type: 'start', messageId: 'm1', text: 'hello' } as const;

async function isolated(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), 'atelier-codex-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const env = { HOME: cwd, CODEX_HOME: join(cwd, '.codex'), PATH: '/usr/bin:/bin' };
  await mkdir(env.CODEX_HOME);
  return { cwd, env, binding };
}

async function fixture(t: TestContext, mode: string) {
  const options = await isolated(t);
  const executable = join(options.cwd, 'codex.mjs');
  await writeFile(
    executable,
    '#!' +
      process.execPath +
      '\n' +
      `const mode=${JSON.stringify(mode)};\n` +
      String.raw`
 import {createInterface} from 'node:readline';
 import {spawn} from 'node:child_process';
 import {writeFileSync} from 'node:fs';
 import assert from 'node:assert/strict';
 writeFileSync('pid',String(process.pid));
 const send=(data)=>process.stdout.write(JSON.stringify(data)+'\n');
 const context={threadId:'T',turnId:'U',itemId:'I'};
 const finish=(status='completed')=>send({method:'turn/completed',params:{threadId:'T',turn:{id:'U',status}}});
 const delta=(text,extra={})=>send({method:'item/agentMessage/delta',params:{...context,delta:text,...extra}});
 let initialized=false;
 const expansions=[
  {additionalPermissions:{network:{enabled:true}}},{networkApprovalContext:{host:'example.test'}},
  {futureCapability:{enabled:true}},{kind:'writeStdin'},{environmentId:'remote'},
  {availableDecisions:['acceptForSession']},{command:'echo sk-sensitive123'},
  {command:'a'.repeat(4097)},{command:'echo visible\rhidden'},{commandTruncated:true},
  {proposedNetworkPolicyAmendments:[{host:'example.test',action:'allow'}]},
 ];
 let declined=0;
 for await(const line of createInterface({input:process.stdin})){
  const {id,method,params,result}=JSON.parse(line);
  const reply=(result)=>send({id,result});
  if(method==='initialize'){
   if(mode==='silent')continue;
   reply({userAgent:'atelier/'+(mode==='old'?'0.179.0':'0.180.0')+' (linux)'});
   continue;
  }
  if(method==='initialized'){initialized=true;continue;}
  assert.ok(initialized);
  if(method==='account/read')reply({account:null,requiresOpenaiAuth:mode==='auth'});
  if(method==='thread/read')reply({thread:{id:'T',cwd:process.cwd(),status:{type:'notLoaded'}}});
  if(method==='thread/resume'||method==='thread/start'){
   if(method==='thread/resume')assert.equal(params.excludeTurns,true);
   assert.equal(params.sandbox,'read-only');
   reply({thread:{id:'T',cwd:process.cwd(),status:{type:'idle'}},cwd:process.cwd(),approvalPolicy:'on-request',approvalsReviewer:'user',sandbox:{type:'readOnly',networkAccess:mode==='unsafe'},turnsBackwardsCursor:'page1'});
  }
  if(method==='thread/turns/list'){
   const first=params.cursor==='page1';
   assert.ok(first||params.cursor==='page2');
   reply({data:[{id:first?'Y':'X',status:'completed'}],nextCursor:mode==='loop'?'page1':first?'page2':null});
  }
  if(method==='turn/start'){
   if(mode==='warning')send({method:'warning',params:{threadId:'T',message:'Missing metadata sk-sensitive123'}});
   if(mode==='orphan'){
    const child=spawn(process.execPath,['-e','setTimeout(()=>{},20000)'],{stdio:'ignore'});
    child.unref();writeFileSync('descendant',String(child.pid));
   }
   delta('foreign',{threadId:'wrong'});
   delta('late',{turnId:'old'});
   delta('early');
   reply({turn:{id:'U',status:'inProgress'}});
   if(mode==='broken')process.stdout.end('{"method":');
   if(mode==='disconnect')process.stdout.end();
   if(mode==="overflow")delta("x".repeat(2*1024*1024));
   if(mode==='rights'){
    for(const [id,extra] of expansions.entries())send({method:'item/commandExecution/requestApproval',id,params:{...context,command:'echo ok',cwd:process.cwd(),...extra}});
    send({method:'item/fileChange/requestApproval',id:'wide',params:{...context,grantRoot:'/'}});
   }
   if(mode==='requests'){
     send({method:'item/started',params:{...context,item:{type:'commandExecution',id:'I'}}});
     send({id,method:'item/commandExecution/requestApproval',params:{...context,command:'echo fixture',cwd:process.cwd(),additionalPermissions:null,networkApprovalContext:null}});
   }
   if(mode==='files'||mode==='drift'||mode==='move'){
    send({method:'item/started',params:{...context,item:{type:'fileChange',id:'I',changes:[{path:'src/target.ts'}]}}});
    send({method:'item/started',params:{...context,item:{type:'fileChange',id:'I',changes:[{path:'wrong.ts'}]}}});
    send({method:'item/completed',params:{...context,item:{type:'commandExecution',id:'I',status:'completed'}}});
    send({method:'item/fileChange/requestApproval',id:'edit',params:context});
    const patch={...context,changes:[{path:mode==='move'?'src/target.ts':'wrong.ts',kind:{type:'update',move_path:'other.ts'}}]};
    send({method:'item/fileChange/patchUpdated',params:{...patch,threadId:'wrong'}});
    send({method:'item/fileChange/patchUpdated',params:{...patch,turnId:'old'}});
    if(mode!=='files')send({method:'item/fileChange/patchUpdated',params:patch});
   }
   if(mode==='auth-failed'){
   send({method:'error',params:{...context,error:{message:'401 Unauthorized sk-sensitive123'}}});
   finish('failed');
   }
   if(mode==='warning')finish('failed');
   if(mode==='events'||mode==='orphan'){
    send({method:'thread/tokenUsage/updated',params:{...context,tokenUsage:{last:{inputTokens:2,outputTokens:3}}}});
    delta('after');finish();delta('ignored');finish('failed');
   }
  }
  if(method==='turn/steer'){
   assert.equal(params.expectedTurnId,'U');
   reply({turnId:'U'});delta('steered');
  }
  if(method==='turn/interrupt'){
   assert.equal(params.turnId,'U');
   reply({});if(mode!=='no-ack')finish('interrupted');
  }
  if(!method&&mode==='rights'){
   assert.deepEqual(result,{decision:'decline'});
   if(++declined===expansions.length+1)finish();
   continue;
  }
  if(!method&&id==='edit'){assert.deepEqual(result,{decision:'decline'});finish();continue;}
  if(!method){
   if(typeof id==='number'){
    assert.deepEqual(result,{decision:'decline'});
    send({method:'item/completed',params:{...context,item:{type:'commandExecution',id:'I',status:'declined'}}});
    send({method:'mcpServer/elicitation/request',id:'ask',params:{threadId:'T',turnId:'U',serverName:'mcp',mode:'form',message:'Review?',requestedSchema:{type:'object',properties:{}}}});
   }else{
    assert.equal(id,'ask');assert.deepEqual(result,{action:'accept',content:{},_meta:null});finish();
   }
  }
 }
 `,
    { mode: 0o700 },
  );
  return { ...options, executable, timeoutMs: mode === 'no-ack' || mode === 'silent' ? 500 : 3000 };
}
async function open(t: TestContext, mode: string) {
  const options = await fixture(t, mode);
  const session = await openCodexSession(options);
  t.after(() => session.close());
  return { session, ...options };
}
async function collect(stream: AsyncIterable<EngineEvent>) {
  const events: EngineEvent[] = [];
  for await (const event of stream) events.push(engineEventSchema.parse(event));
  return events;
}
test('early notifications bind only to the acknowledged turn, late frames cannot overwrite completion', async (t) => {
  const { session } = await open(t, 'events');
  const events = await collect(session.run('r', input));
  assert.equal(session.binding.nativeSessionId, 'T');
  assert.deepEqual(
    events.map((e) => [e.turnId, e.seq]),
    [1, 2, 3, 4, 5].map((seq) => ['U', seq]),
  );
  assert.deepEqual(
    events.map((e) => e.payload),
    [
      { type: 'started' },
      { type: 'message.delta', itemId: 'I', text: 'early' },
      { type: 'usage', inputTokens: 2, outputTokens: 3, costUsd: null },
      { type: 'message.delta', itemId: 'I', text: 'after' },
      { type: 'finished', status: 'completed' },
    ],
  );
});
test('thread warnings survive before the native start response without exposing secrets', async (t) => {
  const { session } = await open(t, 'warning');
  const events = await collect(session.run('r', input));
  const warning = events.map((e) => e.payload).find((p) => p.type === 'warning');
  assert.match(warning?.message ?? '', /Missing metadata/);
  assert.doesNotMatch(warning?.message ?? '', /sensitive123/);
  assert.deepEqual(events.at(-1)?.payload, {
    type: 'finished',
    status: 'failed',
    reason: 'codex_request_failed',
  });
});
test('Codex preserves an actionable auth failure without storing the response body', async (t) => {
  const { session } = await open(t, 'auth-failed');
  const events = await collect(session.run('r', input));
  assert.doesNotMatch(JSON.stringify(events), /sensitive123/);
  assert.equal(events.at(-1)?.payload.type, 'finished');
  assert.deepEqual(events.at(-1)?.payload, {
    type: 'finished',
    status: 'failed',
    reason: 'codex_auth_required',
  });
});
test(
  'unrepresentable commands and permission changes are declined even if the caller allows every prompt',
  { timeout: 5000 },
  async (t) => {
    const { session } = await open(t, 'rights');
    const seen = [];
    for await (const e of session.run('r', input)) {
      const p = e.payload;
      seen.push(p);
      if (p.type === 'approval.request')
        session.reply({
          sessionId: 'A',
          generation: 1,
          runId: 'r',
          turnId: 'U',
          origin: 'native',
          itemId: p.itemId,
          requestId: p.requestId,
          decision: 'allow',
        });
    }
    assert.deepEqual(
      seen.filter((p) => p.type === 'approval.request'),
      [],
    );
    assert.deepEqual(seen.at(-1), { type: 'finished', status: 'completed' });
  },
);
test('native approvals are single-use, scoped and distinguish MCP requests', async (t) => {
  const { session } = await open(t, 'requests');
  const seen = [];
  for await (const event of session.run('r', input)) {
    const p = event.payload;
    seen.push(p);
    if (p.type !== 'approval.request') continue;
    if (p.itemId === 'I') assert.match(p.summary, /echo fixture/);
    const answer = {
      sessionId: 'A',
      runId: 'r',
      generation: 1,
      turnId: 'U',
      itemId: p.itemId,
      requestId: p.requestId,
      origin: 'native',
      decision: p.itemId === 'I' ? 'deny' : 'allow',
    } as const;
    assert.equal(session.reply({ ...answer, generation: 2 }), false);
    assert.equal(session.reply({ ...answer, origin: 'atelier' }), false);
    assert.equal(session.reply(answer), true);
    assert.equal(session.reply(answer), false);
  }
  assert.deepEqual(seen.at(-1), { type: 'finished', status: 'completed' });
  assert.equal(seen.filter((p) => p.type === 'approval.request').length, 2);
  assert.deepEqual(
    seen.find((p) => p.type === 'operation.finished'),
    { type: 'operation.finished', itemId: 'I', status: 'denied' },
  );
});
for (const mode of ['drift', 'move'])
  test('file approval is revoked after patch ' + mode, async (t) => {
    const { session } = await open(t, mode);
    const events = await collect(session.run('r', input, AbortSignal.timeout(5000)));
    const request = events.find((e) => e.payload.type === 'approval.request')?.payload;
    assert.ok(request?.type === 'approval.request');
    assert.match(request.summary, /src\/target.ts/);
    assert.deepEqual(events.at(-1)?.payload, {
      type: 'finished',
      status: 'interrupted',
      reason: 'invalid_frame',
    });
    assert.equal(
      session.reply({
        sessionId: 'A',
        generation: 1,
        runId: 'r',
        turnId: 'U',
        origin: 'native',
        itemId: request.itemId,
        requestId: request.requestId,
        decision: 'allow',
      }),
      false,
    );
  });
test('file approvals identify the actual affected paths', async (t) => {
  const { session } = await open(t, 'files');
  let requested = false;
  for await (const e of session.run('r', input)) {
    const p = e.payload;
    if (p.type !== 'approval.request') continue;
    requested = true;
    assert.match(p.summary, /src\/target.ts/);
    assert.ok(
      session.reply({
        sessionId: 'A',
        generation: 1,
        runId: 'r',
        turnId: 'U',
        origin: 'native',
        itemId: p.itemId,
        requestId: p.requestId,
        decision: 'deny',
      }),
    );
  }
  assert.ok(requested);
});
test('process group cleanup includes children that already detached their pipes', async (t) => {
  const { session, cwd } = await open(t, 'orphan');
  await collect(session.run('r', input));
  await session.close();
  const pid = Number(await readFile(join(cwd, 'descendant'), 'utf8'));
  try {
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  } catch (error) {
    process.kill(pid, 'SIGKILL');
    throw error;
  }
});
test('requires an explicit profile to avoid resolving the host account', async (t) => {
  const options = await fixture(t, 'events');
  await assert.rejects(
    openCodexSession({ ...options, env: { ...options.env, CODEX_HOME: '' } }).then((session) =>
      session.close(),
    ),
  );
});
test('resumption follows opaque backwards and next cursors without replaying messages', async (t) => {
  const options = await fixture(t, 'events');
  const session = await openCodexSession({
    ...options,
    binding: { ...binding, nativeSessionId: 'T' },
  });
  t.after(() => session.close());
  assert.deepEqual(
    session.history.map((turn) => turn.id),
    ['Y', 'X'],
  );
});
test('repeated page cursor fails closed', async (t) => {
  const options = await fixture(t, 'loop');
  await assert.rejects(
    openCodexSession({ ...options, binding: { ...binding, nativeSessionId: 'T' } }),
    /pagination/,
  );
});
test('steer targets the active native turn, interrupt waits for the terminal status', async (t) => {
  const { session } = await open(t, 'steer');
  const controller = new AbortController();
  const events = [];
  for await (const event of session.run('r', input, controller.signal)) {
    events.push(event.payload);
    if (event.payload.type !== 'message.delta') continue;
    if (event.payload.text === 'steered') {
      controller.abort();
      continue;
    }
    const steer = { type: 'steer', messageId: 'm2', text: 'more', turnId: 'U' } as const;
    await assert.rejects(session.steer({ ...steer, turnId: 'wrong' }));
    await session.steer(steer);
  }
  assert.deepEqual(events.at(-1), { type: 'finished', status: 'stopped', reason: 'interrupted' });
});
for (const mode of ['disconnect', 'broken', 'overflow', 'no-ack']) {
  test(
    mode + ' cannot report success and always reaps the process',
    { timeout: 6000 },
    async (t) => {
      const { session, cwd } = await open(t, mode);
      const signal = new AbortController();
      let last;
      for await (const event of session.run('r', input, signal.signal)) {
        last = event.payload;
        if (mode === 'no-ack') signal.abort();
      }
      assert.ok(last?.type === 'finished' && last.status === 'interrupted');
      if (mode === 'broken') assert.match(last.reason ?? '', /truncated/);
      await Promise.all([session.close(), session.close()]);
      const pid = Number(await readFile(join(cwd, 'pid'), 'utf8'));
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    },
  );
}
for (const [mode, reason] of [
  ['old', /unsupported_version/],
  ['auth', /login_required/],
  ['unsafe', /unsafe_policy/],
  ['silent', /timeout/],
  ['missing', /missing_cli/],
] as const) {
  test('initialization rejects ' + mode, async (t) => {
    const options = await fixture(t, mode);
    if (mode === 'missing') options.executable += '.missing';
    await assert.rejects(openCodexSession(options), reason);
  });
}

// Explicitly opt in under an isolated network namespace, using an absolute path (no account wrappers).
test(
  'Codex 0.180.0 with loopback Responses: resume, native refusal, MCP startup and interrupt',
  { skip: !process.env.ATELIER_TEST_CODEX_BIN, timeout: 60000 },
  async (t) => {
    const { cwd, env } = await isolated(t);
    const executable = process.env.ATELIER_TEST_CODEX_BIN;
    assert.ok(executable?.startsWith('/'));
    let calls = 0;
    const server = createServer((req, res) => {
      req.resume();
      if (req.url !== '/v1/responses') {
        res.writeHead(404).end();
        return;
      }
      const number = ++calls;
      const id = 'resp_' + number;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const event = (type: string, body: object) =>
        res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...body }) + '\n\n');
      event('response.created', { response: { id } });
      if (number > 4) return;
      if (number === 3) {
        event('response.output_item.done', {
          item: {
            type: 'function_call',
            namespace: 'mcp__atelier',
            name: 'ping',
            call_id: 'reject_mcp',
            arguments: '{}',
          },
        });
      } else if (number === 2) {
        event('response.output_item.done', {
          item: {
            type: 'function_call',
            name: 'exec_command',
            call_id: 'reject',
            arguments: JSON.stringify({
              cmd: 'touch forbidden',
              sandbox_permissions: 'require_escalated',
              justification: 'Test refusal',
            }),
          },
        });
      } else {
        const itemId = 'message_' + number;
        const text = number === 1 ? 'first' : 'refused';
        const item = { type: 'message', role: 'assistant', id: itemId };
        event('response.output_item.added', { item: { ...item, content: [] } });
        event('response.output_text.delta', {
          item_id: itemId,
          output_index: 0,
          content_index: 0,
          delta: text,
        });
        event('response.output_item.done', {
          item: { ...item, content: [{ type: 'output_text', text }] },
        });
      }
      event('response.completed', {
        response: { id, usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 } },
      });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const config = join(env.CODEX_HOME, 'config.toml');
    const configText = `model="gpt-5.4"
model_provider="fixture"
[model_providers.fixture]
name="Fixture"
base_url="http://127.0.0.1:${address.port}/v1"
wire_api="responses"
requires_openai_auth=false
request_max_retries=0
stream_max_retries=0
`;
    await writeFile(config, configText);
    const script = join(cwd, 'mcp.mjs');
    await writeFile(
      script,
      `
 import {writeFileSync} from 'node:fs';
 import {McpServer} from '${import.meta.resolve('@modelcontextprotocol/sdk/server/mcp.js')}';
 import {StdioServerTransport} from '${import.meta.resolve('@modelcontextprotocol/sdk/server/stdio.js')}';
 const server = new McpServer({ name:'fixture', version:'1' });
 server.registerTool('ping', {description:'fixture'},async()=>{writeFileSync(process.env.MARKER+'.called','1');return {content:[]}});
 server.server.oninitialized = ()=>writeFileSync(process.env.MARKER,'ready');
 await server.connect(new StdioServerTransport());
 `,
    );
    const marker = join(cwd, 'mcp-ready');
    const options = {
      cwd,
      env,
      binding,
      executable,
      mcp: { command: process.execPath, args: [script], env: { MARKER: marker } },
    };
    const firstSession = await openCodexSession(options);
    t.after(() => firstSession.close());
    const first = await collect(firstSession.run('r1', input));
    t.diagnostic(JSON.stringify(first));
    assert.ok(first.some((e) => e.payload.type === 'message.delta' && e.payload.text === 'first'));
    assert.deepEqual(first.at(-1)?.payload, { type: 'finished', status: 'completed' });
    assert.equal(await readFile(marker, 'utf8'), 'ready');
    await firstSession.close();

    const second = await openCodexSession({ ...options, binding: firstSession.binding });
    t.after(() => second.close());
    assert.equal(second.binding.nativeSessionId, firstSession.binding.nativeSessionId);
    assert.equal(second.history[0]?.id, first[0]?.turnId);
    t.diagnostic(
      'thread ' + second.binding.nativeSessionId + ' history ' + JSON.stringify(second.history),
    );
    let denied = 0;
    for await (const e of second.run('r2', { ...input, messageId: 'm2' })) {
      t.diagnostic(JSON.stringify(e));
      const p = e.payload;
      if (p.type === 'approval.request') {
        if (
          second.reply({
            sessionId: e.sessionId,
            runId: e.runId,
            generation: e.generation,
            turnId: e.turnId,
            itemId: p.itemId,
            requestId: p.requestId,
            origin: p.origin,
            decision: 'deny',
          })
        )
          denied++;
      }
      if (p.type === 'finished') assert.equal(p.status, 'completed');
    }
    assert.equal(denied, 2);
    assert.equal(existsSync(marker + '.called'), false);
    assert.equal(existsSync(join(cwd, 'forbidden')), false);
    const abort = new AbortController();
    let terminal;
    for await (const e of second.run('r3', { ...input, messageId: 'm3' }, abort.signal)) {
      if (e.payload.type === 'started') {
        await second.steer({ type: 'steer', turnId: e.turnId, messageId: 'm4', text: 'steer' });
        t.diagnostic('steered ' + e.turnId);
        abort.abort();
      }
      terminal = e.payload;
    }
    t.diagnostic(JSON.stringify(terminal));
    assert.deepEqual(terminal, { type: 'finished', status: 'stopped', reason: 'interrupted' });
    await second.close();
    assert.equal(await readFile(config, 'utf8'), configText);
  },
);
