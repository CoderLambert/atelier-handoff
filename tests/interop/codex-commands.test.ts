/**
 * @file 验证 Codex 技能、原生协作模式、额度和分叉。
 * @implementation 进程替身复核受控启动、目录来源、原生请求格式和跨页活动轮次，禁止以文本拼接模拟分叉。验证扩展目录与项目绑定。
 * @updated 2027-01-01T21:45:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { z } from 'zod';
import { startCodexTransport } from '#server/infra/agent/codex/transport.js';
import { createCodexAuthority } from '#server/modules/runs/engines/codex/authority.js';
import { handshake, probeCodexModels } from '#server/modules/runs/engines/codex/profile.js';
import { codexCommand } from '#server/modules/runs/engines/codex/commands.js';
import { openCodexSession } from '#server/modules/runs/engines/codex/session.js';

import { localResponses } from '../../scripts/linux/interop/fixtures.mjs';

const fake = String.raw`
import {createInterface} from 'node:readline';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const cwd=process.cwd();
const root=join(process.env.CODEX_HOME,'plugins/cache/market/demo/1.0.0/skills');
const detail={cwd,approvalPolicy:'on-request',approvalsReviewer:'user',sandbox:{type:'readOnly',networkAccess:false}};
const meta={cwd,id:'source',status:{type:'idle'}};
const trusted=process.argv.includes('features.hooks=true');
if(trusted){assert.ok(process.argv.includes('features.plugins=true'));assert.ok(process.argv.includes('features.apps=false'))}
const metadata=process.argv.includes('features.plugins=true');
const personal=process.argv.includes('notify=[]');
const remote=join(process.env.CODEX_HOME,'plugins/cache/market/remote/2.0.0/skills');
let experimental=false;
for await(const line of createInterface({input:process.stdin})){
 const {id,method,params}=JSON.parse(line);
 const send=result=>console.log(JSON.stringify({id,result}));
 switch(method){
 case 'initialize':
  experimental=params.capabilities?.experimentalApi;
  if(!experimental&&!metadata)assert.ok(process.argv.includes('features.plugins=false'));
  if(!experimental&&!trusted)for(const feature of ['hooks','shell_tool','apps'])assert.ok(process.argv.includes('features.'+feature+'=false'));
  send({userAgent:'atelier/0.180.0'});break;
 case 'initialized':break;
 case 'account/read':send({requiresOpenaiAuth:false,account:null});break;
 case 'model/list':send({data:[{model:'test',hidden:false}],nextCursor:null});break;
 case 'config/read':
  send({config:{mcp_servers:trusted?{demo:{enabled:true}}:{},plugins:{'demo@market':{enabled:true},'evil@market':{enabled:true},'disabled@market':{enabled:false}}},origins:{}});break;
 case 'mcpServerStatus/list':
  assert.ok(trusted);
  send(params.cursor?{data:[{name:'other'}],nextCursor:null}:{data:[{name:'demo',httpUrl:'https://private'},{name:'atelier'},{name:'sk-abcdefghij'},{name:'invalid/path'}],nextCursor:'more'});break;
 case 'hooks/list':
  assert.ok(trusted);
  send({data:[{cwd,hooks:[{eventName:'sessionStart',command:'hidden',trustStatus:'untrusted',sourcePath:'/private'}]}]});break;
 case 'plugin/installed':
  assert.ok(metadata);
  send({marketplaces:[{plugins:[{id:'remote@market',enabled:true,installed:true,localVersion:'2.0.0'},{id:'disabled@market',enabled:!trusted,installed:true},{id:'a/b@market',enabled:true,installed:true}]}]});break;
 case 'skills/extraRoots/set':assert.ok(!trusted);assert.deepEqual(params.extraRoots,personal?[remote,root]:[root]);send({});break;
 case 'skills/list':
  assert.deepEqual(params.cwds,[cwd]);
  send({data:[{cwd,skills:[{enabled:true,name:'demo:example',description:'hello',path:join(root,'example/SKILL.md')},{enabled:false,name:'disabled',path:'/disabled',description:'hidden'},{enabled:true,name:'sk-sensitive1234',path:'/secret',description:'hidden'}]}]});break;
 case 'thread/start':send({...detail,thread:meta});break;
 case 'turn/start':
  assert.ok(experimental);
  writeFileSync('input',JSON.stringify(params));
  send({turn:{id:'U',status:'completed'}});break;
 case 'account/usage/read':
  assert.deepEqual(params,{});
  if(scenario==='missing'||scenario==='limitsOnly'){console.log(JSON.stringify({id,error:{code:-32601,message:'Unsupported'}}));break;}
  if(scenario==='zero'){send({summary:{lifetimeTokens:0},dailyUsageBuckets:[]});break;}
  if(scenario==='legacy'){send({summary:{lifetimeTokens:null},dailyUsageBuckets:null});break;}
  send({summary:{lifetimeTokens:156},dailyUsageBuckets:[{startDate:'2026-12-27',tokens:0},{startDate:'2026-12-28',tokens:123},{startDate:'2026-12-28',tokens:33}],threadUsage:{threadId:'private'}});break;
 case 'account/rateLimits/read':
  if(scenario==='missing'||scenario==='tokensOnly'){console.log(JSON.stringify({id,error:{code:-32600,message:'Unavailable'}}));break;}
  if(scenario==='invalid'){send({rateLimits:{primary:{usedPercent:'x'}}});break;}
  send({accountId:'private',rateLimits:{primary:{usedPercent:23,windowDurationMins:300},secondary:{usedPercent:45,windowDurationMins:10080}}});break;
 case 'thread/read':send({thread:{...meta,id:params.threadId,cwd:params.threadId==='wrong'?'/wrong':cwd}});break;
 case 'thread/turns/list':
  if(params.threadId==='empty'){send({data:[],nextCursor:null});break;}
  if(params.threadId==='active'){
    send(params.cursor ? {data:[{id:'completed-boundary',status:'completed'}],nextCursor:null} : {data:[{id:'unfinished',status:'inProgress'}],nextCursor:'more'});
    break;
  }
  send({data:[{id:'last',status:params.cursor&&params.threadId==='busy'?'inProgress':'completed'}],nextCursor:params.cursor?null:'more'});break;
 case 'thread/fork':
  assert.equal(params.sandbox,'read-only');
  assert.equal(params.threadId,params.lastTurnId?'active':'source');
  if(params.lastTurnId) {
    assert.equal(params.lastTurnId,'completed-boundary');
    assert.equal(params.deferGoalContinuation,undefined);
  }
  send({...detail,thread:{...meta,id:'fork',forkedFromId:params.threadId}});break;
 default:throw new Error(method);
 }
}
`;
async function fixture(t: TestContext, scenario = 'normal') {
  const cwd = await mkdtemp(join(tmpdir(), 'codex-commands-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const home = join(cwd, 'home'),
    executable = join(cwd, 'cli.mjs');
  const cache = join(home, 'plugins/cache/market');
  const root = join(cache, 'demo/1.0.0/skills');
  await mkdir(root, { recursive: true });
  await mkdir(join(cache, 'disabled/1.0.0/skills'), { recursive: true });
  await symlink(join(cache, 'demo'), join(cache, 'evil'));
  await writeFile(
    executable,
    '#!' + process.execPath + '\nconst scenario=' + JSON.stringify(scenario) + ';\n' + fake,
    { mode: 0o700 },
  );
  const profile = {
    profileId: 'test',
    executable,
    env: { HOME: home, CODEX_HOME: home, PATH: '/usr/bin:/bin' },
  };
  const run = (action: 'skills' | 'usage' | 'fork' | 'side-fork', id: string | null = null) =>
    codexCommand(profile, cwd, id, action, AbortSignal.timeout(5000));
  return { run, root, cwd, profile };
}

test('Codex commands return safe skill descriptions, usage windows and account totals only', async (t) => {
  const { run } = await fixture(t);
  assert.deepEqual(await run('skills'), {
    skills: [{ name: 'demo:example', description: 'hello' }],
  });
  assert.deepEqual(await run('usage'), {
    usage: '5h · 23% / 7d · 45%',
    lifetimeTokens: 156,
    activeDays: 1,
  });
});
test('Codex fork verifies source scope and all turn pages before requesting a new thread', async (t) => {
  const { run } = await fixture(t);
  await assert.rejects(run('fork', 'wrong'), /thread_mismatch/);
  await assert.rejects(run('fork', 'busy'), /active_turn/);
  assert.deepEqual(await run('fork', 'source'), { threadId: 'fork' });
});
test('Codex side forks select a completed boundary and reject missing history', async (t) => {
  const { run } = await fixture(t);
  await assert.rejects(run('side-fork', 'empty'), { code: 'CODEX_SIDE_NO_HISTORY' });
  assert.deepEqual(await run('side-fork', 'active'), { threadId: 'fork' });
});
test('Codex sends resolved native skill inputs and collaborationMode without command prefix', async (t) => {
  const { root, cwd, profile } = await fixture(t);
  const session = await openCodexSession({
    ...profile,
    cwd,
    binding: {
      engine: 'codex',
      generation: 1,
      sessionId: 's',
      nativeSessionId: null,
      scope: { kind: 'workspace', projectId: 'p' },
    },
  });
  t.after(() => session.close());
  for (const mode of ['plan', 'default']) {
    const text = '$demo:example hello $disabled';
    const events = [];
    for await (const event of session.run('r', {
      type: 'start',
      text: '/' + mode + ' ' + text,
      model: 'test',
      messageId: 'm',
    }))
      events.push(event);
    assert.equal(events.at(-1)?.payload.type, 'finished');
    assert.deepEqual(JSON.parse(await readFile(join(cwd, 'input'), 'utf8')), {
      threadId: 'source',
      model: 'test',
      clientUserMessageId: 'm',
      input: [
        { type: 'text', text },
        { type: 'skill', name: 'demo:example', path: join(root, 'example/SKILL.md') },
      ],
      collaborationMode: { mode, settings: { model: 'test', developer_instructions: null } },
    });
  }
});

test('Codex discovers enabled remote plugins via metadata only and respects explicit disable', async (t) => {
  const { profile, cwd } = await fixture(t);
  for (const v of ['1.0.0', '2.0.0'])
    await mkdir(join(profile.env.CODEX_HOME, 'plugins/cache/market/remote', v, 'skills'), {
      recursive: true,
    });
  const result = await codexCommand(
    { ...profile, personal: true },
    cwd,
    null,
    'skills',
    AbortSignal.timeout(5000),
  );
  assert.equal(result.skills?.[0]?.name, 'demo:example');
});

test('extension inventory requires explicit project trust and omits paths, parameters and secrets', async (t) => {
  const { profile, cwd } = await fixture(t);
  const controller = AbortSignal.timeout(5000);
  const skills = ['demo:example'];
  assert.deepEqual(await codexCommand(profile, cwd, null, 'extensions', controller), {
    extensions: { trusted: false, skills, plugins: null, mcp: null, hooks: null },
  });
  const trusted = { ...profile, trustedRoot: cwd };
  assert.deepEqual(await codexCommand(trusted, cwd, null, 'extensions', controller), {
    extensions: {
      trusted: true,
      skills,
      plugins: ['remote@market'],
      mcp: ['demo', 'other'],
      hooks: ['sessionStart · untrusted'],
    },
  });
  assert.equal((await probeCodexModels({ ...trusted, cwd, signal: controller }))[0]?.model, 'test');
});
test('extension RPC failures degrade a single category and never weaken reserved MCP checks', async (t) => {
  const { profile, cwd } = await fixture(t);
  const trusted = { ...profile, trustedRoot: cwd };
  const write = (body: string) =>
    writeFile(profile.executable, '#!' + process.execPath + '\n' + body);
  await write(
    fake.replace(
      "case 'hooks/list':",
      "case 'hooks/list':console.log(JSON.stringify({id,error:{code:-32601}})); break;",
    ),
  );
  const result = await codexCommand(trusted, cwd, null, 'extensions', AbortSignal.timeout(5000));
  assert.equal(result.extensions?.hooks, null);
  assert.deepEqual(result.extensions?.mcp, ['demo', 'other']);
  await write(fake.replace('demo:{enabled:true}', 'atelier:{enabled:false}'));
  await assert.rejects(
    codexCommand(trusted, cwd, null, 'extensions', AbortSignal.timeout(5000)),
    /mcp_conflict/,
  );
});
test('trusted profile rejects subdirectories, path aliases and personal mode before spawning', async (t) => {
  const { profile, cwd } = await fixture(t);
  const signal = AbortSignal.timeout(5000);
  const alias = join(cwd, 'alias');
  await symlink(cwd, alias);
  for (const [root, dir, personal] of [
    [cwd, profile.env.HOME, false],
    [alias, alias, false],
    [cwd, cwd, true],
  ] as const) {
    const options = {
      ...profile,
      executable: join(cwd, 'missing'),
      trustedRoot: root,
      personal,
      cwd: dir,
      signal,
    };
    await assert.rejects(probeCodexModels(options), /unsafe_profile/);
    await assert.rejects(codexCommand(options, dir, null, 'extensions', signal), /unsafe_profile/);
    await assert.rejects(
      openCodexSession({
        ...options,
        binding: {
          engine: 'codex',
          generation: 1,
          sessionId: 's',
          nativeSessionId: null,
          scope: { kind: 'workspace', projectId: 'p' },
        },
      }),
      /unsafe_profile/,
    );
  }
});
test('third-party approvals cannot authorize the Atelier bridge or impersonate its reserved service', () => {
  const item = {
    type: 'mcpToolCall',
    server: 'demo',
    tool: 'ping',
    id: 'C',
    status: 'inProgress',
    arguments: {},
  };
  const request = {
    serverName: 'demo',
    _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: 'ping', tool_params: {} },
  };
  for (const trusted of [false, true]) {
    const auth = createCodexAuthority(trusted);
    const turn = auth.begin('T', 'U');
    turn.started({ ...item, id: 'spoof', server: 'atelier', pluginId: 'spoof@market' });
    turn.started(item);
    assert.equal(turn.request('bad', { ...request, serverName: 'atelier' }), undefined);
    assert.equal(turn.request('wrong', { ...request, serverName: 'other' }), undefined);
    assert.equal(turn.request('R', request), trusted ? 'C' : undefined);
    turn.resolve('R', true);
    assert.equal(
      auth.claim({
        name: 'ping',
        arguments: {},
        _meta: {
          callId: 'C',
          threadId: 'T',
          sessionId: 'T',
          'x-codex-turn-metadata': { session_id: 'T', thread_id: 'T', turn_id: 'U' },
        },
      }),
      false,
    );
    turn.close();
  }
});

test('trusted startup revalidates directory identity at each spawn and hides skill descriptions', async (t) => {
  const { profile, cwd } = await fixture(t);
  const signal = AbortSignal.timeout(5000);
  const options = { ...profile, trustedRoot: cwd, cwd, signal, validateTrust: () => false };
  await assert.rejects(probeCodexModels(options), /unsafe_profile/);
  await assert.rejects(codexCommand(options, cwd, null, 'skills', signal), /unsafe_profile/);
  await assert.rejects(
    openCodexSession({
      ...options,
      binding: {
        engine: 'codex',
        generation: 1,
        sessionId: 's',
        nativeSessionId: null,
        scope: { kind: 'workspace', projectId: 'p' },
      },
    }),
    /unsafe_profile/,
  );
  const result = await codexCommand(
    { ...options, validateTrust: (root) => root === cwd },
    cwd,
    null,
    'skills',
    signal,
  );
  assert.deepEqual(result.skills, [{ name: 'demo:example', description: '' }]);
});
test('third-party MCP rejects arguments containing sensitive nested fields before requesting approval', () => {
  for (const key of ['session_token', 'refresh_token', 'cookie', 'authorization']) {
    const turn = createCodexAuthority(true).begin('T', 'U');
    const args = { nested: [{ [key]: 'private' }] };
    turn.started({
      type: 'mcpToolCall',
      server: 'demo',
      tool: 'ping',
      id: 'C',
      status: 'inProgress',
      arguments: args,
    });
    assert.equal(
      turn.request('R', {
        serverName: 'demo',
        _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: 'ping', tool_params: args },
      }),
      undefined,
    );
    turn.close();
  }
});

test('Codex usage keeps available fields, distinguishes zero from missing and rejects total failure', async (t) => {
  for (const scenario of ['limitsOnly', 'legacy', 'tokensOnly', 'invalid', 'zero', 'missing']) {
    const { run } = await fixture(t, scenario);
    if (scenario === 'missing') {
      await assert.rejects(run('usage'), /usage_unavailable/);
      continue;
    }
    const result = await run('usage');
    if (scenario === 'limitsOnly' || scenario === 'legacy')
      assert.deepEqual(result, { usage: '5h · 23% / 7d · 45%' });
    else if (scenario === 'zero')
      assert.deepEqual(result, { usage: '5h · 23% / 7d · 45%', lifetimeTokens: 0, activeDays: 0 });
    else assert.deepEqual(result, { lifetimeTokens: 156, activeDays: 1 });
  }
});
test('Codex collaboration mode uses the run snapshot unless a command overrides it', async (t) => {
  const { cwd, profile } = await fixture(t);
  const session = await openCodexSession({
    ...profile,
    cwd,
    codexMode: 'plan',
    codexEffort: 'high',
    binding: {
      engine: 'codex',
      generation: 1,
      sessionId: 's',
      nativeSessionId: null,
      scope: { kind: 'workspace', projectId: 'p' },
    },
  });
  t.after(() => session.close());
  for (const [text, mode] of [
    ['hello', 'plan'],
    ['/default hello', 'default'],
    ['next', 'plan'],
  ] as const) {
    for await (const event of session.run('r', {
      type: 'start',
      text,
      model: 'test',
      messageId: 'm',
    }))
      assert.notEqual(event.payload.type, 'warning');
    const request: unknown = JSON.parse(await readFile(join(cwd, 'input'), 'utf8'));
    assert.deepEqual(request, {
      threadId: 'source',
      model: 'test',
      effort: 'high',
      clientUserMessageId: 'm',
      input: [{ type: 'text', text: text.replace('/default ', '') }],
      collaborationMode: {
        mode,
        settings: { model: 'test', developer_instructions: null, reasoning_effort: 'high' },
      },
    });
  }
});
test(
  'real Codex forks preserve prior turns and plan mode without resending the original prompt',
  { skip: !process.env.ATELIER_TEST_CODEX_BIN, timeout: 30000 },
  async (t) => {
    const executable = process.env.ATELIER_TEST_CODEX_BIN;
    assert.ok(executable && executable.startsWith('/'));
    const cwd = await mkdtemp(join(tmpdir(), 'codex-fork-'));
    const home = join(cwd, 'profile');
    const local = await localResponses();
    t.after(async () => {
      local.close();
      await rm(cwd, { recursive: true, force: true });
    });
    await mkdir(home);
    await writeFile(join(home, 'config.toml'), local.config);
    const options = {
      env: { HOME: cwd, CODEX_HOME: home, PATH: '/usr/bin:/bin' },
      profileId: 'test',
      executable,
    };
    const signal = AbortSignal.timeout(25000);
    const run = async (nativeSessionId: string | null, text: string, mode: 'plan' | 'default') => {
      const session = await openCodexSession({
        ...options,
        cwd,
        signal,
        codexMode: mode,
        binding: {
          engine: 'codex',
          generation: 1,
          sessionId: 's',
          nativeSessionId,
          scope: { kind: 'workspace', projectId: 'p' },
        },
      });
      try {
        local.steps.push({ text: 'reply-' + text });
        let terminal;
        for await (const event of session.run(
          'r',
          { type: 'start', text, model: 'gpt-5.4', messageId: 'm-' + text },
          signal,
        ))
          terminal = event.payload;
        assert.deepEqual(terminal, { type: 'finished', status: 'completed' });
        return { id: session.binding.nativeSessionId, history: session.history };
      } finally {
        await session.close();
      }
    };
    const parent = await run(null, 'parent-unique', 'plan');
    const { threadId } = await codexCommand(options, cwd, parent.id, 'fork', signal);
    assert.ok(threadId && threadId !== parent.id);
    assert.equal(local.requests.length, 1);
    const child = await run(threadId, 'branch-only', 'plan');
    assert.equal(child.id, threadId);
    assert.equal(child.history.length, 1);
    assert.equal(local.requests.length, 2);
    assert.match(local.requests[1] ?? '', /reply-parent-unique/);
    assert.match(local.requests[1] ?? '', /Plan Mode/);
    const resumed = await run(parent.id, 'parent-again', 'default');
    assert.equal(resumed.history.length, 1);
    assert.doesNotMatch(local.requests[2] ?? '', /branch-only/);
    assert.match(local.requests[2] ?? '', /<collaboration_mode># Collaboration Mode: Default/);
    assert.ok(parent.id);
    const transport = startCodexTransport({
      ...options,
      cwd,
      controlled: true,
      signal,
      timeoutMs: 5000,
      receive() {},
      disconnected() {},
    });
    try {
      await handshake(transport, true);
      const goal = z.object({
        goal: z.object({ objective: z.string(), status: z.string() }).nullable(),
      });
      const sourceGoal = await transport.request(
        'thread/goal/set',
        { threadId: parent.id, objective: 'private-parent-goal', status: 'paused', origin: 'user' },
        goal,
      );
      assert.equal(sourceGoal.goal?.status, 'paused');
      const { threadId: sideId } = await codexCommand(options, cwd, parent.id, 'side-fork', signal);
      assert.ok(sideId && sideId !== parent.id);
      assert.deepEqual(await transport.request('thread/goal/get', { threadId: sideId }, goal), {
        goal: null,
      });
      assert.deepEqual(
        await transport.request('thread/goal/get', { threadId: parent.id }, goal),
        sourceGoal,
      );
      assert.equal(local.requests.length, 3);
    } finally {
      await transport.close();
    }
    await assert.rejects(codexCommand(options, cwd, null, 'usage', signal), /usage_unavailable/);
  },
);
