/**
 * @file 验收任务复盘对前台工具证据的筛选与时序。
 * @implementation 在独立临时目录离线运行 npm test，混合真实输出和受控工具记录验证复验、新失败和不可信输入。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import type { ToolCall } from '#shared/types.js';
import { verifiedRecovery } from '#server/modules/memory/experience/evidence.js';

const at = (step: number) => new Date(Date.UTC(2027, 0, 1, 0, 0, step)).toISOString();

function call(
  step: number,
  name: string,
  input: object,
  output: string,
  status: ToolCall['status'] = 'succeeded',
): ToolCall {
  const startedAt = at(step * 2);
  return {
    id: 'run:tool-' + String(step),
    runId: 'run',
    sessionId: 'session',
    name,
    inputSummary: JSON.stringify(input),
    output,
    outputLength: output.length,
    outputTruncated: false,
    status,
    startedAt,
    endedAt: at(step * 2 + 1),
    ...(name === 'Bash'
      ? { bashExecution: { phase: 'foreground', controllable: false, lastObservedAt: startedAt } }
      : {}),
  };
}
const bash = (
  step: number,
  command: string,
  output: string,
  status: ToolCall['status'] = 'succeeded',
) => call(step, 'Bash', { command }, output, status);
const output = (stdout: string, extra: object = {}) =>
  JSON.stringify({ stdout, stderr: '', interrupted: false, ...extra });
const edit = call(
  1,
  'Edit',
  { file_path: '/fixture/src/a.ts', old_string: 'a=1', new_string: 'a="ok"' },
  'Updated file',
);
const types = 'src/a.ts(1,1): error TS2322: Type number is not assignable to type string.';
const missing = "Error: Cannot find module 'vite'";
const fail = bash(0, 'npm run build', types, 'failed');
const verify = bash(2, 'npm run build', output('Built in 1s'));
const dependency = bash(0, 'npm run build', missing, 'failed');
const install = bash(1, 'npm ci', output('added 34 packages'));

test('offline npm fixture: an actual failing test, source edit and successful retest', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-npm-recovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'local-recovery',
      private: true,
      scripts: { test: 'node --test answer.test.cjs' },
    }),
  );
  await writeFile(
    join(root, 'answer.test.cjs'),
    "require('node:assert/strict').equal(require('./answer.cjs'), 42);\n",
  );
  const file = join(root, 'answer.cjs');
  const before = 'module.exports = 41;';
  const after = 'module.exports = 42;';
  const run = () =>
    spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test'], {
      encoding: 'utf8',
      cwd: root,
      timeout: 15000,
      shell: process.platform === 'win32',
      env: {
        PATH: dirname(process.execPath) + delimiter + process.env.PATH,
        HOME: root,
        ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
        npm_config_cache: join(root, 'cache'),
        npm_config_offline: 'true',
        npm_config_update_notifier: 'false',
        npm_config_audit: 'false',
      },
    });
  await writeFile(file, before);
  const bad = run();
  assert.ifError(bad.error);
  assert.equal(bad.status, 1, bad.stderr);
  assert.match(bad.stdout + bad.stderr, /ERR_ASSERTION/);
  await writeFile(file, after);
  const good = run();
  assert.ifError(good.error);
  assert.equal(good.status, 0, good.stderr);
  const observed = verifiedRecovery([
    bash(0, 'npm test', 'Exit code 1\n' + bad.stdout + bad.stderr, 'failed'),
    call(
      1,
      'Edit',
      { file_path: file, old_string: before, new_string: after },
      JSON.stringify({ filePath: file, oldString: before, newString: after }),
    ),
    bash(2, 'npm test', output(good.stdout, { stderr: good.stderr })),
  ]);
  assert.deepEqual(observed, {
    manager: 'npm',
    check: 'test',
    cause: 'assertion',
    repair: 'edit',
    failureId: fail.id,
    repairId: edit.id,
    verificationId: verify.id,
    verifiedAt: Date.parse(at(5)),
  });
  t.diagnostic(
    'Local npm test exit statuses: ' + String(bad.status) + ' -> ' + String(good.status),
  );
});

test('classifies only matched failures and keeps no tool text', () => {
  const write = call(
    1,
    'Write',
    { file_path: '/fixture/src/a.js', content: 'const value=42;' },
    'File written',
  );
  for (const [command, error, repair, cause] of [
    ['npm run build', types, edit, 'types'],
    ['pnpm typecheck', types, write, 'types'],
    ['yarn run lint', 'src/a.js:2:3 error Unexpected var no-var', write, 'lint'],
    ['yarn test', 'AssertionError: expected 4, got 2', edit, 'assertion'],
    [
      'pnpm run check',
      output('', { stderr: missing }),
      bash(1, 'pnpm install', 'Done'),
      'dependencies',
    ],
    ['npm run build', missing, install, 'dependencies'],
    [
      'yarn build',
      "Cannot find package '@example/ui'",
      bash(1, 'yarn install', 'Done'),
      'dependencies',
    ],
  ] as const) {
    const result = verifiedRecovery([
      bash(0, command, error, 'failed'),
      repair,
      bash(2, command, 'Passed'),
    ]);
    assert.equal(result?.cause, cause, command);
    assert.equal(result?.manager, command.split(' ')[0]);
    assert.equal(result?.check, command.split(' ').at(-1));
    assert.equal(result?.repair, cause === 'dependencies' ? 'install' : 'edit');
  }
});

test('requires a causal order in the same parent run, with no intervening repeat failure', () => {
  const failedAgain = bash(3, 'npm run build', types, 'failed');
  for (const invalid of [
    [],
    [fail, verify],
    [edit, verify],
    [fail, edit],
    [fail, install, verify],
    [dependency, edit, verify],
    [fail, verify, edit],
    [fail, edit, { ...verify, startedAt: at(2) }],
    [fail, { ...edit, endedAt: null }, verify],
    [fail, edit, { ...verify, sessionId: 'other' }],
    [fail, { ...edit, runId: 'other' }, verify],
    [fail, edit, { ...verify, id: edit.id }],
    [fail, { ...edit, subagentId: 'child' }, verify],
    [fail, edit, bash(2, 'npm test', 'ok')],
    [fail, edit, bash(2, 'pnpm build', 'ok')],
    [dependency, bash(1, 'yarn install', 'Done'), verify],
    [fail, edit, verify, failedAgain],
    [fail, edit, verify, { ...failedAgain, outputTruncated: true }],
    [fail, edit, failedAgain, bash(4, 'npm run build', 'ok')],
    [fail, edit, bash(2, 'npm run build', 'ok', 'denied')],
    [fail, { ...edit, status: 'canceled' as const }, verify],
  ])
    assert.equal(verifiedRecovery(invalid), undefined);
  const laterEdit = call(4, 'Edit', JSON.parse(edit.inputSummary), 'Updated');
  const next = bash(5, 'npm run build', 'built');
  assert.equal(
    verifiedRecovery([fail, edit, verify, failedAgain, laterEdit, next])?.failureId,
    failedAgain.id,
  );
});

test('rejects shortcuts, shell chaining, skipped or failed verification and unsafe inputs', () => {
  for (const command of [
    'npm run build || true',
    'npm run build; echo passed',
    'npm run build\ntrue',
    'npm run build --if-present',
    'npm run build -- --skip',
    'npm run build &',
    'npm run build | tee log',
    'npm run build # ok',
    'npm run build:mock',
    'npx tsc',
    'npm run build --dry-run',
    'npm run build $(echo)',
    'npm run build >log',
  ]) {
    assert.equal(
      verifiedRecovery([bash(0, command, types, 'failed'), edit, bash(2, command, 'ok')]),
      undefined,
      command,
    );
  }
  for (const text of [
    'foo',
    'Exit code 1',
    'failed to resolve unrelated file',
    'TypeScript completed',
    'missing script: build',
    "Cannot find module './local.js'",
  ]) {
    assert.equal(
      verifiedRecovery([bash(0, 'npm run build', text, 'failed'), edit, verify]),
      undefined,
      text,
    );
  }
  for (const text of [
    '',
    'Exit code 1',
    '2 failed, 0 passed',
    'Checks skipped',
    'No tests found',
    '0 tests',
    'error TS2345: invalid',
    'token=supersecret',
    '[output truncated]',
    '{"stdout":"ok"',
    output('ok', { backgroundTaskId: 'task' }),
    output('ok', { interrupted: true }),
    output('ok', { timedOutAfterMs: 100 }),
    output('ok', { exitCode: 1 }),
    output('ok', { persistedOutputPath: 'private.log' }),
    output('ok', { dangerouslyDisableSandbox: true }),
  ]) {
    assert.equal(verifiedRecovery([fail, edit, bash(2, 'npm run build', text)]), undefined, text);
  }
  for (const patch of [
    { outputTruncated: true },
    { outputLength: 1000 },
    { subagentId: 'other' },
    { bashExecution: undefined },
    { bashLog: { status: 'partial' } },
    { bashExecution: { phase: 'background', controllable: false, lastObservedAt: at(4) } },
    { command: 'npm test' },
    { inputSummary: '{"command":"npm run build"' },
    { inputSummary: JSON.stringify({ command: 'npm run build', run_in_background: true }) },
    { inputSummary: JSON.stringify({ command: 'npm run build', dangerouslyDisableSandbox: true }) },
    { inputSummary: JSON.stringify({ command: 'npm run build', cwd: '/elsewhere' }) },
    { name: 'mcp__atelier__run_command' },
    { endedAt: 'broken' },
  ] satisfies Partial<ToolCall>[])
    assert.equal(verifiedRecovery([fail, edit, { ...verify, ...patch }]), undefined);
  for (const repair of [
    call(
      1,
      'Write',
      { file_path: 'package.json', content: '{"scripts":{"build":"true"}}' },
      'written',
    ),
    call(
      1,
      'Edit',
      { file_path: 'x.ts', old_string: 'x', new_string: '// @ts-' + 'ignore' },
      'updated',
    ),
    call(1, 'Edit', { file_path: 'x.ts', old_string: 'x', new_string: 'x' }, 'same'),
    call(
      1,
      'Edit',
      { file_path: 'x.ts', old_string: 'x', new_string: 'password=mysecret' },
      'updated',
    ),
    call(1, 'Edit', JSON.parse(edit.inputSummary), JSON.stringify({ staged: true })),
    { ...edit, outputTruncated: true },
  ])
    assert.equal(verifiedRecovery([fail, repair, verify]), undefined);
  for (const command of [
    'npm ci --dry-run',
    'npm ci ; true',
    'npm install && echo ok',
    'npm install different-package',
  ]) {
    assert.equal(
      verifiedRecovery([dependency, bash(1, command, 'ok'), verify]),
      undefined,
      command,
    );
  }
});

test('a successful tool status cannot override a contradictory or incomplete result', () => {
  for (const text of [
    'Command running in background with ID abc',
    'Build failed',
    'FAIL src/issue.test.ts',
    'Found 1 error.',
    'skipping checks',
    'Build failed with exit code: 1',
    'No tests to run',
    '跳过检查',
    '未执行测试',
    'error TS2345: wrong',
    'NO-OP: verification bypassed',
    'SKI\u001b[31mPPED\u001b[0m',
    output('Done', { exitCode: 127 }),
  ])
    assert.equal(verifiedRecovery([fail, edit, bash(2, 'npm run build', text)]), undefined, text);
  for (const text of [
    'No changes made',
    '{"error":"permission denied"}',
    '{"filePath":"another.ts"}',
    '{"success":false}',
  ]) {
    assert.equal(
      verifiedRecovery([fail, call(1, 'Edit', JSON.parse(edit.inputSummary), text), verify]),
      undefined,
      text,
    );
  }
  for (const repair of [
    call(1, 'Write', { file_path: 'src.test.ts', content: '' }, 'updated'),
    call(
      1,
      'Edit',
      { file_path: 'src.test.ts', old_string: 'assert.equal(actual, 42)', new_string: '' },
      'updated',
    ),
    call(
      1,
      'Edit',
      { file_path: 'src.test.ts', old_string: 'test(', new_string: 'test.skip(' },
      'updated',
    ),
  ])
    assert.equal(verifiedRecovery([fail, repair, verify]), undefined);
});

test('does not invent a missing dependency from a relative source path or unknown executable', () => {
  for (const failed of [
    "Cannot find module './local.js'",
    "Cannot find package '/root/a.js'",
    'sh: foo: not found',
  ]) {
    assert.equal(
      verifiedRecovery([bash(0, 'npm run build', failed, 'failed'), install, verify]),
      undefined,
    );
  }
  for (const failed of [
    'sh: 1: vite: not found',
    'zsh: command not found: vite',
    "Error: Cannot find package 'vite'",
  ]) {
    const evidence = verifiedRecovery([
      bash(0, 'npm run build', failed, 'failed'),
      install,
      verify,
    ]);
    assert.equal(evidence?.cause, 'dependencies', failed);
  }
});
