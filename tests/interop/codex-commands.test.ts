/**
 * @file 验证 Codex 技能、原生协作模式、额度和分叉。
 * @implementation 进程替身复核受控启动、目录来源、原生请求格式和跨页活动轮次，禁止以文本拼接模拟分叉。
 * @updated 2027-01-01T16:30:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { codexCommand } from '#server/modules/runs/engines/codex/commands.js';
import { openCodexSession } from '#server/modules/runs/engines/codex/session.js';

const fake = String.raw`
import {createInterface} from 'node:readline';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const cwd=process.cwd();
const root=join(process.env.CODEX_HOME,'plugins/cache/market/demo/1.0.0/skills');
const detail={cwd,approvalPolicy:'on-request',approvalsReviewer:'user',sandbox:{type:'readOnly',networkAccess:false}};
const meta={cwd,id:'source',status:{type:'idle'}};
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
  if(!experimental)for(const feature of ['hooks','shell_tool','apps'])assert.ok(process.argv.includes('features.'+feature+'=false'));
  send({userAgent:'atelier/0.180.0'});break;
 case 'initialized':break;
 case 'account/read':send({requiresOpenaiAuth:false,account:null});break;
 case 'model/list':send({data:[{model:'test',hidden:false}],nextCursor:null});break;
 case 'config/read':
  send({config:{plugins:{'demo@market':{enabled:true},'evil@market':{enabled:true},'disabled@market':{enabled:false}}},origins:{}});break;
 case 'plugin/installed':
  assert.ok(metadata);
  send({marketplaces:[{plugins:[{id:'remote@market',enabled:true,installed:true,localVersion:'2.0.0'},{id:'disabled@market',enabled:true,installed:true}]}]});break;
 case 'skills/extraRoots/set':assert.deepEqual(params.extraRoots,personal?[remote,root]:[root]);send({});break;
 case 'skills/list':
  assert.deepEqual(params.cwds,[cwd]);
  send({data:[{cwd,skills:[{enabled:true,name:'demo:example',description:'hello',path:join(root,'example/SKILL.md')},{enabled:false,name:'disabled',path:'/disabled',description:'hidden'}]}]});break;
 case 'thread/start':send({...detail,thread:meta});break;
 case 'turn/start':
  assert.ok(experimental);
  writeFileSync('input',JSON.stringify(params));
  send({turn:{id:'U',status:'completed'}});break;
 case 'account/rateLimits/read':send({accountId:'private',rateLimits:{primary:{usedPercent:23,windowDurationMins:300},secondary:{usedPercent:45,windowDurationMins:10080}}});break;
 case 'thread/read':send({thread:{...meta,id:params.threadId,cwd:params.threadId==='wrong'?'/wrong':cwd}});break;
 case 'thread/turns/list':
  send({data:[{id:'last',status:params.cursor&&params.threadId==='busy'?'inProgress':'completed'}],nextCursor:params.cursor?null:'more'});break;
 case 'thread/fork':
  assert.equal(params.sandbox,'read-only');
  assert.equal(params.threadId,'source');
  send({...detail,thread:{...meta,id:'fork',forkedFromId:'source'}});break;
 default:throw new Error(method);
 }
}
`;
async function fixture(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), 'codex-commands-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const home = join(cwd, 'home'),
    executable = join(cwd, 'cli.mjs');
  const cache = join(home, 'plugins/cache/market');
  const root = join(cache, 'demo/1.0.0/skills');
  await mkdir(root, { recursive: true });
  await mkdir(join(cache, 'disabled/1.0.0/skills'), { recursive: true });
  await symlink(join(cache, 'demo'), join(cache, 'evil'));
  await writeFile(executable, '#!' + process.execPath + '\n' + fake, { mode: 0o700 });
  const profile = {
    profileId: 'test',
    executable,
    env: { HOME: home, CODEX_HOME: home, PATH: '/usr/bin:/bin' },
  };
  const run = (action: 'skills' | 'usage' | 'fork', id: string | null = null) =>
    codexCommand(profile, cwd, id, action, AbortSignal.timeout(5000));
  return { run, root, cwd, profile };
}

test('Codex commands return safe skill descriptions and usage windows only', async (t) => {
  const { run } = await fixture(t);
  assert.deepEqual(await run('skills'), {
    skills: [{ name: 'demo:example', description: 'hello' }],
  });
  assert.deepEqual(await run('usage'), { usage: '5h · 23% / 7d · 45%' });
});
test('Codex fork verifies source scope and all turn pages before requesting a new thread', async (t) => {
  const { run } = await fixture(t);
  await assert.rejects(run('fork', 'wrong'), /thread_mismatch/);
  await assert.rejects(run('fork', 'busy'), /active_turn/);
  assert.deepEqual(await run('fork', 'source'), { threadId: 'fork' });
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
