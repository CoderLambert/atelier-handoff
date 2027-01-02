/**
 * @file 回归测试：验证 VS Code 风格 Timeline（时间线）在宿主 Git 服务（文件/工作区日志、分页、单文件与全提交 Diff、重命名跟踪、合并/根提交、二进制、中文空格路径、非 Git/空仓库、权限与路径越权校验）及前端纯工具与面板集成层的端到端行为。
 * @implementation 使用真实临时 Git 仓库验证 plugin-host-services 与 createHostServiceContainer 的权限边界，并覆盖 timeline-utils 与 TimelinePanel 关键契约。
 * @updated 2026-12-23T18:40:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createHostServiceContainer } from '#server/modules/plugins/host-services/container.js';
import { createPluginHostGitAdapter } from '#server/runtime/plugin-host-services.js';
import {
  formatRelativeTimelineTime,
  resolveTimelineScope,
  splitUnifiedDiffByFile,
  unescapeGitQuotedPath,
} from '../../examples/plugins/code-explorer-ide/src/client/timeline-utils.js';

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
        id === 'proj-1' ? ({ id: 'proj-1', name: 'demo', path: dir } as never) : undefined,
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

    const alphaLog = await git.log('proj-1', 20, { path: 'alpha.ts' });
    assert.deepEqual(
      alphaLog.map((c) => c.oid),
      [c3, c1],
    );

    const workspaceLog = await git.log('proj-1', 20);
    assert.deepEqual(
      workspaceLog.map((c) => c.oid),
      [c3, c2, c1],
    );

    const pagedLog = await git.log('proj-1', 1, { skip: 1 });
    assert.deepEqual(
      pagedLog.map((c) => c.oid),
      [c2],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('plugin host git.commitDiff returns root commit diff, file diff, working-tree diff, workspace file list, and rejects invalid oid or path traversal', async () => {
  const { dir, c1, c3 } = createTempRepoFixture();
  try {
    const git = createGitAdapterForDir(dir);

    // 1. Root commit diff (c1) both workspace & file-scoped
    const rootWsDiff = await git.commitDiff!('proj-1', c1);
    assert.equal(rootWsDiff.oid, c1);
    assert.equal(rootWsDiff.binary, false);
    assert.deepEqual(rootWsDiff.files, [{ status: 'A', path: 'alpha.ts' }]);
    assert.match(rootWsDiff.diff, /\+export const alpha = 1;/);

    const rootFileDiff = await git.commitDiff!('proj-1', c1, { path: 'alpha.ts' });
    assert.deepEqual(rootFileDiff.files, [{ status: 'A', path: 'alpha.ts' }]);
    assert.match(rootFileDiff.diff, /\+export const alpha = 1;/);

    // 2. Single-file commit diff for c3 on alpha.ts
    const fileCommitDiff = await git.commitDiff!('proj-1', c3, { path: 'alpha.ts' });
    assert.equal(fileCommitDiff.oid, c3);
    assert.equal(fileCommitDiff.binary, false);
    assert.match(fileCommitDiff.diff, /-export const alpha = 1;/);
    assert.match(fileCommitDiff.diff, /\+export const alpha = 2;/);
    assert.doesNotMatch(fileCommitDiff.diff, /beta\.ts/);

    // 3. Compare c1 against current working tree on alpha.ts (1 -> 3)
    const wtDiff = await git.commitDiff!('proj-1', c1, {
      path: 'alpha.ts',
      compareWithWorkingTree: true,
    });
    assert.match(wtDiff.diff, /-export const alpha = 1;/);
    assert.match(wtDiff.diff, /\+export const alpha = 3;/);

    // 4. Workspace commit diff for c3 lists both alpha.ts and beta.ts
    const wsDiff = await git.commitDiff!('proj-1', c3);
    assert.deepEqual(wsDiff.files.map((f) => f.path).sort(), ['alpha.ts', 'beta.ts']);
    assert.match(wsDiff.diff, /alpha\.ts/);
    assert.match(wsDiff.diff, /beta\.ts/);

    // 5. Reject flag-like invalid oid
    await assert.rejects(() => git.commitDiff!('proj-1', '--exec=evil'), /INVALID_INPUT|提交|oid/i);

    // 6. Reject path traversal on both git.log and git.commitDiff
    await assert.rejects(() => git.log('proj-1', 10, { path: '../outside.txt' }));
    await assert.rejects(() => git.commitDiff!('proj-1', c3, { path: '../outside.txt' }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('plugin host git handles non-git directory and empty repo (unborn HEAD) gracefully', async () => {
  const nonGitDir = mkdtempSync(join(tmpdir(), 'atelier-nongit-'));
  const emptyRepoDir = mkdtempSync(join(tmpdir(), 'atelier-emptygit-'));
  try {
    runGit(emptyRepoDir, ['init', '-b', 'main']);

    const nonGit = createGitAdapterForDir(nonGitDir);
    assert.deepEqual(await nonGit.log('proj-1', 10), []);
    await assert.rejects(
      () => nonGit.commitDiff!('proj-1', '1234567'),
      (err: unknown) => (err as { code?: string })?.code === 'GIT_NOT_REPOSITORY',
    );

    const emptyGit = createGitAdapterForDir(emptyRepoDir);
    assert.deepEqual(await emptyGit.log('proj-1', 10), []);
  } finally {
    rmSync(nonGitDir, { recursive: true, force: true });
    rmSync(emptyRepoDir, { recursive: true, force: true });
  }
});

test('plugin host git handles renamed files (--follow + pre-rename commitDiff), merge commits, binary files, and Chinese+space paths', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-timeline-edge-'));
  try {
    runGit(dir, ['init', '-b', 'main']);

    // Commit 1: original file before rename
    writeFileSync(join(dir, 'old-name.ts'), 'export const value = 1;\n', 'utf8');
    runGit(dir, ['add', 'old-name.ts']);
    runGit(dir, ['commit', '-m', 'feat: create old-name']);
    const cOriginal = runGit(dir, ['rev-parse', 'HEAD']);

    // Commit 2: rename old-name.ts -> new-name.ts
    runGit(dir, ['mv', 'old-name.ts', 'new-name.ts']);
    runGit(dir, ['commit', '-m', 'refactor: rename to new-name']);
    const cRename = runGit(dir, ['rev-parse', 'HEAD']);

    // Commit 3: binary file
    writeFileSync(join(dir, 'icon.bin'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]));
    runGit(dir, ['add', 'icon.bin']);
    runGit(dir, ['commit', '-m', 'chore: add binary asset']);
    const cBinary = runGit(dir, ['rev-parse', 'HEAD']);

    // Commit 4: Chinese + space filename
    mkdirSync(join(dir, '文档'), { recursive: true });
    const zhRel = '文档/中文 笔记.md';
    writeFileSync(join(dir, zhRel), '# 标题\n第一行\n', 'utf8');
    runGit(dir, ['add', zhRel]);
    runGit(dir, ['commit', '-m', 'docs: add chinese spaced note']);
    const cZh = runGit(dir, ['rev-parse', 'HEAD']);

    // Commit 5: merge commit from feature branch
    runGit(dir, ['checkout', '-b', 'feat-branch']);
    writeFileSync(join(dir, 'feature.ts'), 'export const feat = true;\n', 'utf8');
    runGit(dir, ['add', 'feature.ts']);
    runGit(dir, ['commit', '-m', 'feat: branch commit']);
    runGit(dir, ['checkout', 'main']);
    writeFileSync(join(dir, 'main-only.ts'), 'export const mainOnly = true;\n', 'utf8');
    runGit(dir, ['add', 'main-only.ts']);
    runGit(dir, ['commit', '-m', 'chore: main commit']);
    runGit(dir, ['merge', '--no-ff', 'feat-branch', '-m', 'merge: feat-branch']);
    const cMerge = runGit(dir, ['rev-parse', 'HEAD']);

    const git = createGitAdapterForDir(dir);

    // 1. --follow history for new-name.ts includes both cRename and cOriginal
    const followLog = await git.log('proj-1', 20, { path: 'new-name.ts' });
    assert.deepEqual(
      followLog.map((c) => c.oid),
      [cRename, cOriginal],
    );

    // 2. Viewing pre-rename commit cOriginal via current path new-name.ts resolves historical path old-name.ts
    const preRenameDiff = await git.commitDiff!('proj-1', cOriginal, { path: 'new-name.ts' });
    assert.equal(preRenameDiff.binary, false);
    assert.deepEqual(preRenameDiff.files, [{ status: 'A', path: 'old-name.ts' }]);
    assert.match(preRenameDiff.diff, /\+export const value = 1;/);

    // 3. Binary commit returns binary: true
    const binDiff = await git.commitDiff!('proj-1', cBinary, { path: 'icon.bin' });
    assert.equal(binDiff.binary, true);

    // 4. Chinese + space path is unescaped in files[] and splitUnifiedDiffByFile decodes it cleanly
    const zhDiff = await git.commitDiff!('proj-1', cZh);
    assert.deepEqual(zhDiff.files, [{ status: 'A', path: zhRel }]);
    const zhSections = splitUnifiedDiffByFile(zhDiff.diff);
    assert.equal(zhSections.length, 1);
    assert.equal(zhSections[0]?.path, zhRel);
    assert.equal(zhSections[0]?.additions, 2);
    assert.equal(zhSections[0]?.deletions, 0);

    // 5. Merge commit diff against first parent includes feature.ts
    const mergeDiff = await git.commitDiff!('proj-1', cMerge);
    assert.deepEqual(mergeDiff.files, [{ status: 'A', path: 'feature.ts' }]);
    assert.match(mergeDiff.diff, /\+export const feat = true;/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createHostServiceContainer enforces git:read authorization on git.log and git.commitDiff', async () => {
  const { dir, c3 } = createTempRepoFixture();
  try {
    const git = createGitAdapterForDir(dir);
    let grantedPermissions: string[] = [];
    const digest = 'a'.repeat(64);
    const container = createHostServiceContainer({
      lifecycle: {
        registerTrustedHostKillSwitch: () => () => {},
        registerHooks: () => () => {},
        readPreferences: () => ({ allowTrustedHostPlugins: true }),
        getInstalledRecord: () => ({
          id: 'community.code-explorer-ide',
          trustLevel: 'trusted-host',
          packageDigest: digest,
          trustedApprovedDigest: digest,
          grantedPermissions,
          enabled: true,
        }),
        isEnabled: () => true,
        isEnabledForProject: () => true,
      } as never,
      bindings: {
        git,
        fs: { closeAllWatchers: () => {}, closeWatchersForPlugin: () => {} },
        workspace: { clearAllListeners: () => {}, clearListenersForPlugin: () => {} },
        credentials: {},
      } as never,
    });
    const services = container.forPlugin('community.code-explorer-ide', 'proj-1');

    await assert.rejects(
      async () => services.git.log(10),
      (err: unknown) =>
        /PERMISSION|git:read/i.test(
          String((err as { code?: string; message?: string })?.code ?? '') +
            String((err as { message?: string })?.message ?? ''),
        ),
    );
    await assert.rejects(
      async () => services.git.commitDiff!(c3),
      (err: unknown) =>
        /PERMISSION|git:read/i.test(
          String((err as { code?: string; message?: string })?.code ?? '') +
            String((err as { message?: string })?.message ?? ''),
        ),
    );

    grantedPermissions = ['git:read'];
    const commits = await services.git.log(10);
    assert.equal(commits.length, 3);
    const diff = await services.git.commitDiff!(c3);
    assert.equal(diff.oid, c3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('timeline-utils decodes git quoted UTF-8 paths, detects binary sections, and counts additions/deletions only inside @@ hunks', () => {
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

  // UTF-8 octal escape decoding ("文档/中文 笔记.md")
  assert.equal(
    unescapeGitQuotedPath(
      '"\\346\\226\\207\\346\\241\\243/\\344\\270\\255\\346\\226\\207 \\347\\254\\224\\350\\256\\260.md"',
    ),
    '文档/中文 笔记.md',
  );

  const complexDiff = [
    'diff --git "a/\\346\\226\\207\\346\\241\\243/\\344\\270\\255\\346\\226\\207 \\347\\254\\224\\350\\256\\260.md" "b/\\346\\226\\207\\346\\241\\243/\\344\\270\\255\\346\\226\\207 \\347\\254\\224\\350\\256\\260.md"',
    'index 1111111..2222222 100644',
    '--- "a/\\346\\226\\207\\346\\241\\243/\\344\\270\\255\\346\\226\\207 \\347\\254\\224\\350\\256\\260.md"',
    '+++ "b/\\346\\226\\207\\346\\241\\243/\\344\\270\\255\\346\\226\\207 \\347\\254\\224\\350\\256\\260.md"',
    '@@ -1 +1,2 @@',
    '-old line',
    '+new line 1',
    '+new line 2',
    'diff --git a/logo.png b/logo.png',
    'new file mode 100644',
    'Binary files /dev/null and b/logo.png differ',
  ].join('\n');

  const sections = splitUnifiedDiffByFile(complexDiff);
  assert.equal(sections.length, 2);
  assert.equal(sections[0]?.path, '文档/中文 笔记.md');
  assert.equal(sections[0]?.additions, 2);
  assert.equal(sections[0]?.deletions, 1);
  assert.equal(sections[0]?.binary, false);
  assert.equal(sections[1]?.path, 'logo.png');
  assert.equal(sections[1]?.additions, 0);
  assert.equal(sections[1]?.deletions, 0);
  assert.equal(sections[1]?.binary, true);
});

test('FileTreeSidebar mounts TimelinePanel alongside OutlinePanel', () => {
  const sidebarSrc = readFileSync(
    resolve(process.cwd(), 'examples/plugins/code-explorer-ide/src/client/FileTreeSidebar.tsx'),
    'utf8',
  );
  assert.match(sidebarSrc, /<TimelinePanel\b/);
  const timelineSrc = [
    readFileSync(
      resolve(process.cwd(), 'examples/plugins/code-explorer-ide/src/client/TimelinePanel.tsx'),
      'utf8',
    ),
    readFileSync(
      resolve(
        process.cwd(),
        'examples/plugins/code-explorer-ide/src/client/timeline-panel/CommitDiffModal.tsx',
      ),
      'utf8',
    ),
  ].join('\n');
  assert.match(timelineSrc, /'git\.log'/);
  assert.match(timelineSrc, /'git\.commitDiff'/);
  assert.match(timelineSrc, /timeline\.diffBinary/);
});
