/**
 * @file 校验本机 gh CLI PR 状态与创建封装的单元测试。
 * @implementation 通过可注入 mock GhCliRunner 覆盖 gh 缺失、未登录、非 GitHub 仓库、无 PR、CI rollup 汇总、创建 PR 与非法分支名拦截。
 * @updated 2026-12-29T21:15:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '#shared/errors.js';
import { createGitPr, readGitPrStatus, summarizePrChecks, type GhCliRunner } from './github-pr.js';

test('readGitPrStatus maps ENOENT to gh_missing without throwing', async () => {
  const runner: GhCliRunner = async () => ({
    stdout: '',
    stderr: '',
    exitCode: 127,
    enoent: true,
  });

  const result = await readGitPrStatus('/tmp/repo', { runner });
  assert.deepEqual(result, {
    available: false,
    reason: 'gh_missing',
    pr: null,
  });
});

test('readGitPrStatus maps unauthenticated stderr cleanly', async () => {
  const runner: GhCliRunner = async () => ({
    stdout: '',
    stderr: 'To get started with GitHub CLI, please run:  gh auth login',
    exitCode: 4,
  });

  const result = await readGitPrStatus('/tmp/repo', { runner });
  assert.deepEqual(result, {
    available: false,
    reason: 'unauthenticated',
    pr: null,
  });
});

test('readGitPrStatus maps non-GitHub remotes cleanly', async () => {
  const runner: GhCliRunner = async () => ({
    stdout: '',
    stderr: 'none of the git remotes configured for this repository point to a known GitHub host',
    exitCode: 1,
  });

  const result = await readGitPrStatus('/tmp/repo', { runner });
  assert.deepEqual(result, {
    available: false,
    reason: 'not_github',
    pr: null,
  });
});

test('readGitPrStatus maps no pull requests found to available with null pr', async () => {
  const runner: GhCliRunner = async () => ({
    stdout: '',
    stderr: 'no pull requests found for branch "feat/demo"',
    exitCode: 1,
  });

  const result = await readGitPrStatus('/tmp/repo', { branch: 'feat/demo', runner });
  assert.deepEqual(result, {
    available: true,
    pr: null,
  });
});

test('readGitPrStatus parses open PR and normalizes mixed statusCheckRollup', async () => {
  const captured: { args?: readonly string[]; cwd?: string } = {};
  const runner: GhCliRunner = async (args, options) => {
    captured.args = args;
    captured.cwd = options.cwd;
    return {
      exitCode: 0,
      stderr: '',
      stdout: JSON.stringify({
        number: 42,
        title: 'feat: add pr status pill',
        url: 'https://github.com/acme/demo/pull/42',
        state: 'OPEN',
        isDraft: false,
        baseRefName: 'main',
        headRefName: 'feat/pr-pill',
        reviewDecision: 'REVIEW_REQUIRED',
        statusCheckRollup: [
          {
            __typename: 'CheckRun',
            name: 'build',
            status: 'COMPLETED',
            conclusion: 'SUCCESS',
            detailsUrl: 'https://github.com/acme/demo/actions/runs/1',
          },
          {
            __typename: 'CheckRun',
            name: 'lint',
            status: 'COMPLETED',
            conclusion: 'SKIPPED',
          },
          {
            __typename: 'CheckRun',
            name: 'test',
            status: 'COMPLETED',
            conclusion: 'FAILURE',
          },
          {
            __typename: 'CheckRun',
            name: 'e2e',
            status: 'IN_PROGRESS',
            conclusion: null,
          },
          {
            __typename: 'StatusContext',
            context: 'ci/legacy-ok',
            state: 'SUCCESS',
            targetUrl: 'https://ci.example.com/1',
          },
          {
            __typename: 'StatusContext',
            context: 'ci/legacy-err',
            state: 'ERROR',
          },
          {
            __typename: 'StatusContext',
            context: 'ci/legacy-pending',
            state: 'EXPECTED',
          },
        ],
      }),
    };
  };

  const result = await readGitPrStatus('/tmp/repo', { branch: 'feat/pr-pill', runner });
  assert.equal(captured.cwd, '/tmp/repo');
  assert.deepEqual(captured.args, [
    'pr',
    'view',
    'feat/pr-pill',
    '--json',
    'number,title,url,state,isDraft,baseRefName,headRefName,reviewDecision,statusCheckRollup',
  ]);
  assert.equal(result.available, true);
  assert.ok(result.pr);
  assert.equal(result.pr.number, 42);
  assert.equal(result.pr.state, 'OPEN');
  assert.equal(result.pr.checks.length, 7);
  assert.deepEqual(summarizePrChecks(result.pr.checks), {
    passed: 3,
    failed: 2,
    pending: 2,
  });
});

test('readGitPrStatus rejects invalid branch ref before invoking runner', async () => {
  let called = false;
  const runner: GhCliRunner = async () => {
    called = true;
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  await assert.rejects(() => readGitPrStatus('/tmp/repo', { branch: '../evil..ref', runner }));
  assert.equal(called, false);
});

test('createGitPr passes --draft and parses URL and PR number', async () => {
  const captured: { args?: readonly string[] } = {};
  const runner: GhCliRunner = async (args) => {
    captured.args = args;
    return {
      stdout: 'Creating pull request...\nhttps://github.com/acme/demo/pull/108\n',
      stderr: '',
      exitCode: 0,
    };
  };

  const created = await createGitPr(
    '/tmp/repo',
    {
      title: 'feat: draft pr',
      body: 'Details here',
      baseRef: 'main',
      headRef: 'feat/draft',
      draft: true,
    },
    { runner },
  );

  assert.deepEqual(captured.args, [
    'pr',
    'create',
    '--title=feat: draft pr',
    '--body=Details here',
    '--base',
    'main',
    '--head',
    'feat/draft',
    '--draft',
  ]);
  assert.deepEqual(created, {
    number: 108,
    url: 'https://github.com/acme/demo/pull/108',
  });
});

test('createGitPr throws AppError when gh is missing', async () => {
  const runner: GhCliRunner = async () => ({
    stdout: '',
    stderr: '',
    exitCode: 127,
    enoent: true,
  });

  await assert.rejects(
    () =>
      createGitPr(
        '/tmp/repo',
        { title: 'feat: fails cleanly', body: '', baseRef: 'main', draft: false },
        { runner },
      ),
    (error: unknown) => error instanceof AppError && error.status === 502,
  );
});

test('createGitPr safely binds leading-dash title and body via --flag=value and rejects non-http URLs', async () => {
  let receivedArgs: readonly string[] = [];
  const res = await createGitPr(
    '/tmp/repo',
    { title: '--web - fix login', body: '- item 1', baseRef: 'main' },
    {
      runner: async (args) => {
        receivedArgs = args;
        return { stdout: 'https://github.com/org/repo/pull/99\n', stderr: '', exitCode: 0 };
      },
    },
  );
  assert.equal(res.number, 99);
  assert.ok(receivedArgs.includes('--title=--web - fix login'));
  assert.ok(receivedArgs.includes('--body=- item 1'));

  await assert.rejects(() =>
    readGitPrStatus('/tmp/repo', {
      runner: async () => ({
        stdout: JSON.stringify({
          number: 1,
          title: 'evil',
          url: 'javascript:alert(1)',
          state: 'OPEN',
          isDraft: false,
          baseRefName: 'main',
          headRefName: 'feat',
          reviewDecision: null,
          statusCheckRollup: [],
        }),
        stderr: '',
        exitCode: 0,
      }),
    }),
  );
});
