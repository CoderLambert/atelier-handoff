/**
 * @file 核验 Codex 原生档位、能力协商和敏感操作前的拒绝条件。
 * @implementation 通过受控配置回执和离线 CLI 替身校验模型、默认推理强度与越界策略。
 * @updated 2027-01-01T19:38:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { policy } from '#server/modules/runs/engines/codex/policy.js';
import { openCodexSession, probeCodexModels } from '#server/modules/runs/engines/codex/index.js';
import { createCodexAuthority } from '#server/modules/runs/engines/codex/authority.js';

test('Codex defaults to read-only and refuses broader or stale effective policies', () => {
  const readonly = policy();
  const auto = policy('auto');
  const full = policy('full-access');
  assert.deepEqual(readonly.params, {
    sandbox: 'read-only',
    approvalPolicy: 'on-request',
    approvalsReviewer: 'user',
  });
  const response = {
    approvalPolicy: 'on-request',
    approvalsReviewer: 'auto_review',
    sandbox: { type: 'workspaceWrite', writableRoots: [], networkAccess: false },
  };
  auto.verify(response);
  assert.throws(() => readonly.verify(response), /unsafe_policy/);
  assert.throws(() => full.verify(response), /unsafe_policy/);
  assert.throws(() => auto.verify({ ...response, approvalsReviewer: 'user' }), /unsafe_policy/);
  assert.throws(
    () => auto.verify({ ...response, sandbox: { ...response.sandbox, networkAccess: true } }),
    /unsafe_policy/,
  );
  assert.throws(
    () => auto.verify({ ...response, sandbox: { ...response.sandbox, writableRoots: ['/'] } }),
    /unsafe_policy/,
  );
  assert.throws(() => auto.verify({ ...response, approvalPolicy: 'never' }), /unsafe_policy/);
});

test('Codex publishes supported visible model efforts, rejects mismatches before issuing a host grant', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'codex-policy-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const executable = join(cwd, 'fixture.mjs');
  await writeFile(
    executable,
    '#!' +
      process.execPath +
      '\n' +
      String.raw`
 import {createInterface} from 'node:readline';
 for await(const line of createInterface({input:process.stdin})){
 const {id,method,params}=JSON.parse(line);
 const send=result=>console.log(JSON.stringify({id,result}));
 switch(method){
 case 'initialize':send({userAgent:'atelier/0.180.0'});break;
 case 'initialized':break;
 case 'account/read':send({requiresOpenaiAuth:false,account:null});break;
 case 'config/read':send({config:{},origins:{}});break;
 case 'model/list':
  if(params.cursor)send({data:[{model:'legacy',hidden:false}],nextCursor:null});
  else send({data:[
  {model:'hidden',hidden:true},
  {model:'fixture',hidden:false,defaultReasoningEffort:'high',supportedReasoningEfforts:['low','high','high','future'].map(reasoningEffort=>({reasoningEffort}))}
  ],nextCursor:'next'});
  break;
 default:process.exit(1);
 }
 }
 `,
    { mode: 0o700 },
  );
  const options = {
    cwd,
    executable,
    env: { PATH: '/usr/bin:/bin', HOME: cwd, CODEX_HOME: cwd },
    signal: AbortSignal.timeout(6000),
  };
  assert.deepEqual(await probeCodexModels(options), [
    { model: 'fixture', efforts: ['low', 'high'], defaultEffort: 'high' },
    { model: 'legacy', efforts: [] },
  ]);
  await assert.rejects(
    openCodexSession({
      ...options,
      codexAccess: 'auto',
      codexEffort: 'xhigh',
      binding: {
        engine: 'codex',
        nativeSessionId: null,
        generation: 1,
        sessionId: 's',
        scope: { kind: 'workspace', projectId: 'p' },
      },
      host: {
        model: 'fixture',
        authority: createCodexAuthority(),
        async connect() {
          throw new Error('unexpected_grant');
        },
      },
    }),
    /effort_unavailable/,
  );
});
