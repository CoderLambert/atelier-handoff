/**
 * @file 回归测试：验证 VS Code 风格 Timeline（时间线）在宿主 Git 服务（文件/工作区日志、分页、单文件与全提交 Diff、OID 校验）及前端纯工具与面板集成层的端到端行为。
 * @implementation 使用真实临时 Git 仓库验证 plugin-host-services 的 git.log(--follow/skip) 与 git.commitDiff，并覆盖 timeline-utils 与 TimelinePanel 静态契约。
 * @updated 2026-12-23T18:14:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createPluginHostGitAdapter } from '#server/runtime/plugin-host-services.js';
import {
  formatRelativeTimelineTime,
  resolveTimelineScope,
  splitUnifiedDiffByFile,
} from '../examples/plugins/code-explorer-ide/src/client/timeline-utils.js';

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Timeline Tester',
      GIT_AUTHOR_EMAIL: 'timeline@example.com',
      GIT_COMMITTER_NAME: 'Timeline Tester',
      GIT_COMMITTER_EMAIL: 'timeline@example.com',
    },
  }).trim();
}

function createTempRepoFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-timeline-'));
  runGit(dir, ['init', '-b', 'main']);

  writeFileSync(join(dir, 'alpha.ts'), 'export const alpha = 1;\n', 'utf8');
  runGit(dir, ['add', 'alpha.ts']);
  runGit(dir, ['commit', '-m', 'feat: add alpha']);
  const c1 = runGit(dir, ['rev-parse', 'HEAD']);

  writeFileSync(join(dir, 'beta.ts'), 'export const beta = 1;\n', 'utf8');
  runGit(dir, ['add', 'beta.ts']);
  runGit(dir, ['commit', '-m', 'feat: add beta']);
  const c2 = runGit(dir, ['rev-parse', 'HEAD']);

  writeFileSync(
    join(dir, 'alpha.ts'),
    'export const alpha = 2;\nexport const extra = true;\n',
    'utf8',
  );
  writeFileSync(join(dir, 'beta.ts'), 'export const beta = 2;\n', 'utf8');
  runGit(dir, ['add', 'alpha.ts', 'beta.ts']);
  runGit(dir, ['commit', '-m', 'fix: update alpha and beta']);
  const c3 = runGit(dir, ['rev-parse', 'HEAD']);

  // Uncommitted working tree change on alpha.ts for compare-with-working-tree test
  writeFileSync(
    join(dir, 'alpha.ts'),
    'export const alpha = 3;\nexport const extra = true;\n',
    'utf8',
  );

  return { dir, c1, c2, c3 };
}

function createGitAdapterForDir(dir: string) {
  return createPluginHostGitAdapter({
    projects: {
      getProject: (id) =>
        id === 'proj-1'
          ? ({ id: 'proj-1', name: 'demo', path: dir } as never)
          : undefined,
    },
    worktrees: {
      activeWriteSummary: () => ({ count: 0, paths: [] }),
      writeCheckout: async () => {
        throw new Error('unused');
      },
    } as never,
  });
}

test('plugin host git.log supports file-scoped history, workspace history, and skip pagination', async () => {
  const { dir, c1, c2, c3 } = createTempRepoFixture();
  try {
    const git = createGitAdapterForDir(dir);

    // File-scoped log for alpha.ts should only contain c3 and c1 (skipping c2 which only touched beta.ts)
    const alphaLog = await git.log('proj-1', 20, { path: 'alpha.ts' });
    assert.deepEqual(
      alphaLog.map((c) => c.oid),
      [c3, c1],
    );

    // Workspace log returns all 3 commits
    const workspaceLog = await git.log('proj-1', 20);
    assert.deepEqual(
      workspaceLog.map((c) => c.oid),
      [c3, c2, c1],
    );

    // Pagination with skip=1, limit=1 returns c2
    const pagedLog = await git.log('proj-1', 1, { skip: 1 });
    assert.deepEqual(
      pagedLog.map((c) => c.oid),
      [c2],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('plugin host git.commitDiff returns file diff, working-tree compare diff, workspace file list, and rejects invalid oid', async () => {
  const { dir, c1, c3 } = createTempRepoFixture();
  try {
    const git = createGitAdapterForDir(dir);

    // 1. Single-file commit diff for c3 on alpha.ts
    const fileCommitDiff = await git.commitDiff!('proj-1', c3, { path: 'alpha.ts' });
    assert.equal(fileCommitDiff.oid, c3);
    assert.match(fileCommitDiff.diff, /-export const alpha = 1;/);
    assert.match(fileCommitDiff.diff, /\+export const alpha = 2;/);
    assert.doesNotMatch(fileCommitDiff.diff, /beta\.ts/);

    // 2. Compare c1 against current working tree on alpha.ts (1 -> 3)
    const wtDiff = await git.commitDiff!('proj-1', c1, {
      path: 'alpha.ts',
      compareWithWorkingTree: true,
    });
    assert.match(wtDiff.diff, /-export const alpha = 1;/);
    assert.match(wtDiff.diff, /\+export const alpha = 3;/);

    // 3. Workspace commit diff for c3 lists both alpha.ts and beta.ts
    const wsDiff = await git.commitDiff!('proj-1', c3);
    assert.deepEqual(
      wsDiff.files.map((f) => f.path).sort(),
      ['alpha.ts', 'beta.ts'],
    );
    assert.match(wsDiff.diff, /alpha\.ts/);
    assert.match(wsDiff.diff, /beta\.ts/);

    // 4. Reject flag-like invalid oid
    await assert.rejects(() => git.commitDiff!('proj-1', '--exec=evil'), /INVALID_INPUT|提交|oid/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('timeline-utils formats relative times, resolves scope, and splits multi-file unified diffs', () => {
  const now = Date.parse('2026-12-23T18:00:00.000Z');
  assert.equal(formatRelativeTimelineTime('2026-12-23T17:59:40.000Z', now, 'en'), 'now');
  assert.equal(formatRelativeTimelineTime('2026-12-23T17:45:00.000Z', now, 'en'), '15m');
  assert.equal(formatRelativeTimelineTime('2026-12-23T08:00:00.000Z', now, 'en'), '10 hrs');
  assert.equal(formatRelativeTimelineTime('2026-12-21T18:00:00.000Z', now, 'en'), '2 days');
  assert.equal(formatRelativeTimelineTime('2026-12-23T08:00:00.000Z', now, 'zh-CN'), '10 小时前');
  assert.equal(formatRelativeTimelineTime('2026-12-21T18:00:00.000Z', now, 'zh-CN'), '2 天前');

  assert.equal(resolveTimelineScope('file', 'src/app.ts'), 'file');
  assert.equal(resolveTimelineScope('file', null), 'workspace');
  assert.equal(resolveTimelineScope('file', '@external/lib.d.ts'), 'workspace');
  assert.equal(resolveTimelineScope('workspace', 'src/app.ts'), 'workspace');

  const multiDiff = [
    'diff --git a/a.ts b/a.ts',
    '--- a/a.ts',
    '+++ b/a.ts',
    '@@ -1 +1,2 @@',
    '-const a = 1;',
    '+const a = 2;',
    '+const b = 3;',
    'diff --git a/c.ts b/c.ts',
    '--- a/c.ts',
    '+++ b/c.ts',
    '@@ -1 +1 @@',
    '-old',
    '+new',
  ].join('\n');
  const sections = splitUnifiedDiffByFile(multiDiff);
  assert.equal(sections.length, 2);
  assert.equal(sections[0]?.path, 'a.ts');
  assert.equal(sections[0]?.additions, 2);
  assert.equal(sections[0]?.deletions, 1);
  assert.equal(sections[1]?.path, 'c.ts');
  assert.equal(sections[1]?.additions, 1);
  assert.equal(sections[1]?.deletions, 1);
});

test('FileTreeSidebar mounts TimelinePanel alongside OutlinePanel', () => {
  const sidebarSrc = readFileSync(
    resolve(process.cwd(), 'examples/plugins/code-explorer-ide/src/client/FileTreeSidebar.tsx'),
    'utf8',
  );
  assert.match(sidebarSrc, /<TimelinePanel\b/);
  const timelineSrc = readFileSync(
    resolve(process.cwd(), 'examples/plugins/code-explorer-ide/src/client/TimelinePanel.tsx'),
    'utf8',
  );
  assert.match(timelineSrc, /'git\.log'/);
  assert.match(timelineSrc, /'git\.commitDiff'/);
});
