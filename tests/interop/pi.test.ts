/**
 * @file 验证 Pi 的离线探测、原生会话、流式消息及停止确认。
 * @implementation 受控替身覆盖握手和错误。选择运行的真实 Pi 连接隔离 HOME 中的本机回环模型。
 * @updated 2027-01-01T20:45:00+08:00
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createPiFactory, inspectPi } from '#server/modules/runs/engines/pi/index.js';
import type { EngineContext } from '#server/modules/runs/engines/router/types.js';
import { engineEventSchema, type EngineEvent } from '#shared/sessions/interop/index.js';
import { createInventoryHost } from '../../scripts/checks/agent-interop/workbench-audit.mjs';

const linux = { skip: process.platform !== 'linux' || process.arch !== 'x64', timeout: 20000 };
function unexpected(): never {
  throw new Error('unexpected tool');
}
async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'pi-session-'));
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
      engine: 'pi',
      profileId: 'pi',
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
  const open = createPiFactory(options);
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

test('Pi refuses a stale binding or an untrusted scope before starting CLI', linux, async (t) => {
  const { context, open } = await fixture(t);
  context.binding.nativeSessionId = 'missing';
  await assert.rejects(open(context), /resume_unavailable/);
  context.binding.engine = 'acp';
  await assert.rejects(open(context), /unsafe_policy/);
});

test(
  'Pi probes in isolation and rejects wrong RPC ids or incomplete responses',
  linux,
  async (t) => {
    const { options } = await fixture(t);
    for (const [id, tail, reason] of [
      ['get_available_models', '\n', 'login_required'],
      ['other', '\n', 'unsupported_profile'],
      ['get_available_models', '', 'unsupported_profile'],
    ] as const) {
      const reply = JSON.stringify({
        type: 'response',
        id,
        command: 'get_available_models',
        success: true,
        data: { models: [] },
      });
      await writeFile(
        options.executable,
        '#!' +
          process.execPath +
          '\n' +
          "for(const key of ['--offline','--no-approve','--no-mcp','--no-tools','--no-session','--no-extensions'])if(!process.argv.includes(key))process.exit(1);\n" +
          'process.stdin.once("data",()=>process.stdout.end(' +
          JSON.stringify(reply + tail) +
          '));',
        { mode: 0o700 },
      );
      assert.equal((await inspectPi(options)).reason, reason);
    }
  },
);

test(
  'Pi 1.11 CLI with loopback streams, resumes and confirms abort',
  { ...linux, skip: linux.skip || process.env.ATELIER_TEST_PI !== '1' },
  async (t) => {
    const { options, context, turn } = await fixture(t);
    const requests: string[] = [];
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const part of req) body += part;
      requests.push(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (content: string, finish: string | null) =>
        res.write(
          'data: ' +
            JSON.stringify({
              id: 'local',
              object: 'chat.completion.chunk',
              created: 1,
              model: 'fixture',
              choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: finish }],
            }) +
            '\n\n',
        );
      send('local output', null);
      if (requests.length !== 3) {
        send('', 'stop');
        res.end('data: [DONE]\n\n');
      }
    });
    server.listen(0, '127.0.0.1');
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const dir = join(options.home, '.pi', 'agent');
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'models.json'),
      JSON.stringify({
        providers: {
          loopback: {
            baseUrl: 'http://127.0.0.1:' + address.port + '/v1',
            api: 'openai-completions',
            apiKey: 'local',
            models: [{ id: 'fixture' }, { id: 'next' }],
          },
        },
      }),
    );
    await writeFile(options.executable, '#!/bin/sh\nexport HOME="$PWD"\nexec /usr/bin/pi "$@"\n', {
      mode: 0o700,
    });
    assert.deepEqual((await inspectPi(options)).models.sort(), [
      'loopback/fixture',
      'loopback/next',
    ]);
    const first = await turn('first question');
    assert.deepEqual(first.at(-1), { type: 'finished', status: 'completed' });
    assert.ok(first.some((p) => p.type === 'message.delta' && p.text === 'local output'));
    assert.equal(
      first.some((p) => p.type === 'usage'),
      false,
    );
    context.run.config.model = 'loopback/next';
    const original = context.binding.nativeSessionId;
    assert.deepEqual((await turn('second question')).at(-1), {
      type: 'finished',
      status: 'completed',
    });
    assert.equal(original, context.binding.nativeSessionId);
    assert.equal(JSON.parse(requests[1] ?? '{}').model, 'next');
    assert.match(requests[1] ?? '', /first question/u);
    assert.deepEqual((await turn('third question', true)).at(-1), {
      type: 'finished',
      status: 'stopped',
    });
  },
);

test('Pi reaps a helper after its parent exits and all stdio closes', linux, async (t) => {
  const { options } = await fixture(t);
  await writeFile(
    options.executable,
    '#!' +
      process.execPath +
      '\n' +
      `
 process.stdin.once('data',()=>{
 const helper=require('node:child_process').spawn('/usr/bin/sleep',['5'],{stdio:'ignore'});
 helper.unref();
 require('node:fs').writeFileSync('helper.pid',String(helper.pid));
 process.stdout.write(JSON.stringify({type:'response',command:'get_available_models',id:'get_available_models',success:true,data:{models:[]}})+'\\n',()=>process.exit(0));
 });
 `,
    { mode: 0o700 },
  );
  const info = await inspectPi(options);
  const pid = Number(await readFile(join(options.home, 'helper.pid'), 'utf8'));
  assert.ok(Number.isSafeInteger(pid) && pid > 1);
  assert.equal(info.reason, 'login_required');
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
});

test(
  'Pi rejects unconfirmed settlements and malformed retries before reporting totals',
  linux,
  async (t) => {
    for (const invalidRetry of [false, true]) {
      const { options, open, context } = await fixture(t);
      await writeFile(
        options.executable,
        '#!' +
          process.execPath +
          '\n' +
          `
 const send=frame=>console.log(JSON.stringify(frame));
 const model={provider:'loopback',id:'fixture'};
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const {type,id}=JSON.parse(line);
 const data={get_state:{sessionId:'owned',sessionFile:process.argv[process.argv.indexOf('--session')+1]},get_available_models:{models:[model]},set_model:model,prompt:{disposition:'started'}}[type];
 send({type:'response',command:type,id,success:true,data});
 if(type==='prompt'){
 send({type:'message_end',message:{role:'assistant',stopReason:'stop',usage:{input:5,output:3,cacheRead:0,cacheWrite:0}}});
 if(${invalidRetry})send({type:'message_end',message:{role:'assistant'}});
 send({type:'agent_settled',aborted:${invalidRetry ? 'false' : 'undefined'}});
 }
 });
 `,
        { mode: 0o700 },
      );
      const session = await open(context);
      const seen: string[] = [];
      try {
        await assert.rejects(async () => {
          for await (const event of session.run(
            context.run.id,
            { type: 'start', model: 'loopback/fixture', messageId: 'input', text: 'test' },
            context.signal,
          ))
            seen.push(engineEventSchema.parse(event).payload.type);
        }, /pi_unconfirmed/);
        assert.deepEqual(seen, ['started']);
      } finally {
        await session.close();
      }
    }
  },
);
