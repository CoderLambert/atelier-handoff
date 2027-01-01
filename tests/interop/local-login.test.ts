/**
 * @file 覆盖本机登录启动边界与生命周期。
 * @implementation 用临时 CLI 替身验证官方参数、环境隔离、独占、启动失败、超时、取消和关闭，不发起真实认证。
 * @updated 2027-01-01T13:39:00+08:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createLocalLogin } from '#server/runtime/interop/login.js';
import { AppError } from '#shared/errors.js';

async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'atelier-login-'));
  const executable = join(home, 'fake codex');
  const login = createLocalLogin();
  t.after(async () => {
    await login.close();
    await rm(home, { recursive: true, force: true });
  });
  await writeFile(
    executable,
    `#!${process.execPath}
const { writeFileSync } = require('node:fs');
const { CODEX_HOME, HOME, PATH } = process.env;
writeFileSync(CODEX_HOME + '/started', JSON.stringify([
  process.argv.slice(2), process.cwd(), HOME, PATH,
  Object.keys(process.env).filter(k => /KEY|TOKEN|BROWSER|NODE_OPTIONS|PROXY|BASE_URL/.test(k)),
]));
setInterval(() => {}, 1000);
`,
    { mode: 0o700 },
  );
  return { home, executable, login };
}

test('local login confines the native CLI and is exclusive until cancellation or close', async (t) => {
  const { home, executable, login } = await fixture(t);
  assert.equal(login.pending(), false);
  const previous = process.env.OPENAI_API_KEY;
  try {
    process.env.OPENAI_API_KEY = 'unused-test-key';
    login.start(executable, home);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  }
  assert.equal(login.pending(), true);
  assert.throws(() => login.start(executable, home), { code: 'LOGIN_PENDING' });
  await t.waitFor(() =>
    assert.deepEqual(JSON.parse(readFileSync(join(home, 'started'), 'utf8')), [
      [
        'login',
        '-c',
        'model_provider="openai"',
        '-c',
        'chatgpt_base_url="https://chatgpt.com/backend-api/"',
        '-c',
        'openai_base_url="https://api.openai.com/v1"',
      ],
      homedir(),
      homedir(),
      '/usr/bin:/bin',
      [],
    ]),
  );
  await Promise.all([login.cancel(), login.cancel()]);
  assert.equal(login.pending(), false);
  login.start(executable, home);
  await login.close();
  assert.equal(login.pending(), false);
  assert.throws(() => login.start(executable, home), { code: 'SHUTTING_DOWN' });
});

test('failed launch hides local paths and releases the login slot', async (t) => {
  const { home, executable, login } = await fixture(t);
  for (const invalid of ['codex', join(home, 'missing')]) {
    assert.throws(
      () => login.start(invalid, home),
      (error) =>
        error instanceof AppError &&
        error.code === 'LOGIN_UNAVAILABLE' &&
        !error.message.includes(home),
    );
    assert.equal(login.pending(), false);
  }
  login.start(executable, home);
  await login.cancel();
});

test('local login timeout ends the subprocess', async (t) => {
  const { home, executable, login } = await fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  login.start(executable, home);
  t.mock.timers.tick(5 * 60_000);
  t.mock.timers.reset();
  await t.waitFor(() => assert.equal(login.pending(), false));
});
