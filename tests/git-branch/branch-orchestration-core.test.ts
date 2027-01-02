/**
 * @file 验证并行分支编排的领域契约、exclusivePaths 冲突雷达、越界改动检测与云端 Git Preflight。
 * @implementation 覆盖 15 态状态机、URL 安全协议约束与语义审批指纹校验、glob 路径交集/跨关闭节点串行依赖/字面量问号/共享白名单豁免、越界文件检测以及全部分支同步与异常输出路径。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { describe, test } from 'node:test';
import {
  branchTaskCardSchema,
  cloudApprovalRequestSchema,
  cloudBindingSchema,
  orchestrationWaveSchema,
  type BranchTaskCard,
} from '../../shared/branch-orchestration/index.js';
import {
  detectOutOfScopeFiles,
  detectWaveConflicts,
  patternsOverlap,
} from '../../server/modules/branch-orchestration/git/conflict-radar.js';
import { runCloudGitPreflight } from '../../server/modules/branch-orchestration/git/preflight.js';

function makeTask(overrides: Partial<BranchTaskCard> = {}): BranchTaskCard {
  const now = '2026-12-23T01:00:00.000Z';
  return {
    id: 'task-1',
    waveId: 'wave-1',
    ticketId: null,
    title: 'Sample task',
    branchName: 'feat/sample',
    baseCommit: '1234567890abcdef',
    executor: 'local-worktree',
    status: 'draft',
    exclusivePaths: ['server/modules/alpha/**'],
    sharedAppendPaths: ['shared/i18n/**'],
    verificationCommands: ['npm test'],
    promptText: 'Implement alpha',
    dependsOnTaskIds: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('branch orchestration domain schemas', () => {
  test('validates wave, full 15-state task card, and rejects transient ref on approval action', () => {
    const wave = orchestrationWaveSchema.parse({
      id: 'wave-1',
      projectId: 'proj-1',
      title: 'M2 Parallel Wave',
      parentBranch: 'test/m1',
      baseCommit: 'abcdef1234567890',
      checkpointCommit: null,
      designDocPath: 'docs/parallel-branch-workbench-design.md',
      status: 'planning',
      createdAt: '2026-12-23T01:00:00.000Z',
      updatedAt: '2026-12-23T01:00:00.000Z',
    });
    assert.equal(wave.baseCommit, 'abcdef1234567890');

    for (const status of [
      'draft',
      'conflict_blocked',
      'launching',
      'prefilled',
      'running',
      'needs_human_auth',
      'needs_approval',
      'fallback_clipboard',
      'ready_for_verify',
      'verifying',
      'verified',
      'needs_human_review',
      'merged',
      'closed',
      'failed',
    ] as const) {
      const parsed = branchTaskCardSchema.parse(makeTask({ status }));
      assert.equal(parsed.status, status);
    }

    assert.throws(() =>
      cloudApprovalRequestSchema.parse({
        id: 'req-1',
        detectedAt: '2026-12-23T01:00:00.000Z',
        summary: 'Allow command?',
        riskLevel: 'high',
        actions: [{ role: 'button', name: '允许', kind: 'approve', ref: 'r1-2' }],
      }),
    );
  });

  test('cloudBindingSchema restricts entryUrl and sessionUrl to safe http(s) URLs without credentials', () => {
    const baseBinding = {
      providerId: 'gemini-web',
      entryUrl: 'https://gemini.google.com/app',
      sessionKind: 'task' as const,
      launchMode: 'auto-send' as const,
      repoConnected: true,
      turnCount: 0,
      maxTurns: 3,
    };

    assert.equal(cloudBindingSchema.safeParse(baseBinding).success, true);
    assert.equal(
      cloudBindingSchema.safeParse({
        ...baseBinding,
        sessionUrl: 'https://gemini.google.com/app/abc123',
      }).success,
      true,
    );

    for (const badUrl of [
      'javascript:alert(1)',
      'file:///etc/passwd',
      'https://user:pass@gemini.google.com/app',
    ]) {
      assert.equal(
        cloudBindingSchema.safeParse({ ...baseBinding, entryUrl: badUrl }).success,
        false,
        `entryUrl must reject ${badUrl}`,
      );
      assert.equal(
        cloudBindingSchema.safeParse({ ...baseBinding, sessionUrl: badUrl }).success,
        false,
        `sessionUrl must reject ${badUrl}`,
      );
    }
  });
});

describe('exclusivePaths conflict radar', () => {
  test('patternsOverlap handles exact files, recursive globs, single-level globs, literal ?, and disjoint paths', () => {
    assert.equal(patternsOverlap('server/a.ts', './server/a.ts'), true);
    assert.equal(
      patternsOverlap('server/modules/git/**', 'server/modules/git/worktree/managed-root.ts'),
      true,
    );
    assert.equal(patternsOverlap('server/modules/*', 'server/modules/foo.ts'), true);
    assert.equal(patternsOverlap('server/modules/*', 'server/modules/sub/foo.ts'), false);
    assert.equal(patternsOverlap('server/modules/alpha/**', 'server/modules/beta/**'), false);
    assert.equal(patternsOverlap('frontend/src/a.tsx', 'frontend/src/ab.tsx'), false);
    assert.equal(patternsOverlap('src/file?*.ts', 'src/fil.ts'), false);
    assert.equal(patternsOverlap('src/file?*.ts', 'src/file.ts'), false);
    assert.equal(patternsOverlap('src/file?*.ts', 'src/file?v1.ts'), true);
  });

  test('detectWaveConflicts flags parallel exclusivePaths overlap, ignores sharedAppendPaths, serial dependencies, and closed tasks', () => {
    const taskA = makeTask({
      id: 'task-a',
      branchName: 'feat/a',
      exclusivePaths: ['server/modules/browser/**', 'shared/desktop/browser.ts'],
      sharedAppendPaths: ['shared/i18n/catalogs/inspector.ts'],
    });
    const taskB = makeTask({
      id: 'task-b',
      branchName: 'feat/b',
      exclusivePaths: ['shared/desktop/browser.ts'],
      sharedAppendPaths: ['shared/i18n/catalogs/inspector.ts'],
    });
    const taskC = makeTask({
      id: 'task-c',
      branchName: 'feat/c',
      exclusivePaths: ['server/modules/browser/helper.ts'],
      dependsOnTaskIds: ['task-a'],
    });
    const taskD = makeTask({
      id: 'task-d',
      branchName: 'feat/d',
      exclusivePaths: ['server/modules/browser/helper.ts'],
      dependsOnTaskIds: ['task-c'], // transitive dependency on task-a
    });
    const taskClosed = makeTask({
      id: 'task-closed',
      branchName: 'feat/old',
      status: 'closed',
      exclusivePaths: ['shared/desktop/browser.ts'],
    });
    const taskSharedOnly = makeTask({
      id: 'task-shared',
      branchName: 'feat/shared',
      exclusivePaths: ['frontend/src/features/new-widget/**'],
      sharedAppendPaths: ['shared/i18n/catalogs/inspector.ts'],
    });

    const conflicts = detectWaveConflicts([taskA, taskB, taskC, taskD, taskClosed, taskSharedOnly]);
    assert.equal(conflicts.length, 1);
    assert.deepEqual(conflicts[0], {
      taskAId: 'task-a',
      taskBId: 'task-b',
      patternA: 'shared/desktop/browser.ts',
      patternB: 'shared/desktop/browser.ts',
      reason: 'exact',
    });
  });

  test('detectWaveConflicts preserves transitive dependencies through closed or merged intermediate tasks', () => {
    const taskA = makeTask({
      id: 'task-a',
      branchName: 'feat/a',
      status: 'running',
      exclusivePaths: ['server/modules/shared.ts'],
    });
    const taskMiddleClosed = makeTask({
      id: 'task-middle',
      branchName: 'feat/middle',
      status: 'closed',
      exclusivePaths: ['server/modules/other.ts'],
      dependsOnTaskIds: ['task-a'],
    });
    const taskC = makeTask({
      id: 'task-c',
      branchName: 'feat/c',
      status: 'draft',
      exclusivePaths: ['server/modules/shared.ts'],
      dependsOnTaskIds: ['task-middle'],
    });

    assert.deepEqual(detectWaveConflicts([taskA, taskMiddleClosed, taskC]), []);
  });

  test('detectOutOfScopeFiles allows exclusivePaths and sharedAppendPaths and flags unexpected edits', () => {
    const outOfScope = detectOutOfScopeFiles(
      ['server/modules/alpha/service.ts', 'shared/i18n/catalogs/inspector.ts', 'desktop/main.mts'],
      ['server/modules/alpha/**'],
      ['shared/i18n/**'],
    );
    assert.deepEqual(outOfScope, ['desktop/main.mts']);
  });
});

describe('runCloudGitPreflight', () => {
  test('passes when local parentBranch matches origin/<parentBranch>', async () => {
    const result = await runCloudGitPreflight({
      repoPath: '/repo',
      parentBranch: 'test/m1',
      runGit: async (args) => {
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/heads/test/m1') {
          return { exitCode: 0, stdout: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n', stderr: '' };
        }
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/remotes/origin/test/m1') {
          return { exitCode: 0, stdout: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n', stderr: '' };
        }
        if (args[0] === 'rev-list') {
          return { exitCode: 0, stdout: '0\t0\n', stderr: '' };
        }
        throw new Error(`unexpected git args: ${args.join(' ')}`);
      },
    });

    assert.equal(result.ok, true);
    assert.equal(result.localHead, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.equal(result.remoteHead, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.equal(result.aheadCount, 0);
    assert.equal(result.behindCount, 0);
    assert.deepEqual(result.issues, []);
  });

  test('rejects empty or option-like parentBranch without invoking git', async () => {
    let called = false;
    const result = await runCloudGitPreflight({
      repoPath: '/repo',
      parentBranch: '--verify',
      runGit: async () => {
        called = true;
        return { exitCode: 0, stdout: '', stderr: '' };
      },
    });

    assert.equal(called, false);
    assert.equal(result.ok, false);
    assert.equal(result.issues[0]?.code, 'GIT_COMMAND_FAILED');
  });

  test('blocks when local parentBranch is missing', async () => {
    const result = await runCloudGitPreflight({
      repoPath: '/repo',
      parentBranch: 'feat/missing',
      runGit: async () => ({
        exitCode: 128,
        stdout: '',
        stderr: 'fatal: Needed a single revision',
      }),
    });

    assert.equal(result.ok, false);
    assert.equal(result.issues[0]?.code, 'LOCAL_BRANCH_MISSING');
  });

  test('blocks when local parentBranch has unpushed commits ahead of origin', async () => {
    const result = await runCloudGitPreflight({
      repoPath: '/repo',
      parentBranch: 'test/m1',
      runGit: async (args) => {
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/heads/test/m1') {
          return { exitCode: 0, stdout: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n', stderr: '' };
        }
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/remotes/origin/test/m1') {
          return { exitCode: 0, stdout: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n', stderr: '' };
        }
        if (args[0] === 'rev-list') {
          return { exitCode: 0, stdout: '2\t0\n', stderr: '' };
        }
        throw new Error(`unexpected git args: ${args.join(' ')}`);
      },
    });

    assert.equal(result.ok, false);
    assert.equal(result.aheadCount, 2);
    assert.equal(result.issues[0]?.code, 'LOCAL_AHEAD_OF_REMOTE');
    assert.equal(result.issues[0]?.suggestedCommand, 'git push origin test/m1');
  });

  test('blocks when local parentBranch is behind or diverged from origin', async () => {
    const result = await runCloudGitPreflight({
      repoPath: '/repo',
      parentBranch: 'test/m1',
      runGit: async (args) => {
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/heads/test/m1') {
          return { exitCode: 0, stdout: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n', stderr: '' };
        }
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/remotes/origin/test/m1') {
          return { exitCode: 0, stdout: 'cccccccccccccccccccccccccccccccccccccccc\n', stderr: '' };
        }
        if (args[0] === 'rev-list') {
          return { exitCode: 0, stdout: '1\t3\n', stderr: '' };
        }
        throw new Error(`unexpected git args: ${args.join(' ')}`);
      },
    });

    assert.equal(result.ok, false);
    assert.equal(result.aheadCount, 1);
    assert.equal(result.behindCount, 3);
    assert.deepEqual(
      result.issues.map((issue) => issue.code),
      ['LOCAL_AHEAD_OF_REMOTE', 'LOCAL_BEHIND_REMOTE'],
    );
    assert.equal(result.issues[1]?.suggestedCommand, 'git pull --ff-only origin test/m1');
  });

  test('fails closed with GIT_COMMAND_FAILED when rev-list count output is malformed', async () => {
    const result = await runCloudGitPreflight({
      repoPath: '/repo',
      parentBranch: 'test/m1',
      runGit: async (args) => {
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/heads/test/m1') {
          return { exitCode: 0, stdout: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n', stderr: '' };
        }
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/remotes/origin/test/m1') {
          return { exitCode: 0, stdout: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n', stderr: '' };
        }
        if (args[0] === 'rev-list') {
          return { exitCode: 0, stdout: 'not-a-number\n', stderr: '' };
        }
        throw new Error(`unexpected git args: ${args.join(' ')}`);
      },
    });

    assert.equal(result.ok, false);
    assert.equal(result.issues[0]?.code, 'GIT_COMMAND_FAILED');
  });

  test('blocks when origin/<parentBranch> does not exist yet', async () => {
    const result = await runCloudGitPreflight({
      repoPath: '/repo',
      parentBranch: 'feat/new-parent',
      runGit: async (args) => {
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/heads/feat/new-parent') {
          return { exitCode: 0, stdout: 'cccccccccccccccccccccccccccccccccccccccc\n', stderr: '' };
        }
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/remotes/origin/feat/new-parent') {
          return { exitCode: 128, stdout: '', stderr: 'fatal: Needed a single revision' };
        }
        throw new Error(`unexpected git args: ${args.join(' ')}`);
      },
    });

    assert.equal(result.ok, false);
    assert.equal(result.issues[0]?.code, 'REMOTE_BRANCH_MISSING');
    assert.equal(result.issues[0]?.suggestedCommand, 'git push -u origin feat/new-parent');
  });

  test('reports GIT_COMMAND_FAILED (not LOCAL_BRANCH_MISSING) when repoPath is not a git repository', async () => {
    const result = await runCloudGitPreflight({
      repoPath: tmpdir(),
      parentBranch: 'main',
    });

    assert.equal(result.ok, false);
    assert.equal(result.issues[0]?.code, 'GIT_COMMAND_FAILED');
  });

  test('shell-quotes parentBranch and remoteName in suggestedCommand when metacharacters appear', async () => {
    const result = await runCloudGitPreflight({
      repoPath: '/repo',
      parentBranch: 'feat/$(id)',
      remoteName: "origin's",
      runGit: async (args) => {
        if (args[0] === 'rev-parse' && args.at(-1) === 'refs/heads/feat/$(id)') {
          return { exitCode: 0, stdout: 'cccccccccccccccccccccccccccccccccccccccc\n', stderr: '' };
        }
        if (args[0] === 'rev-parse' && args.at(-1) === "refs/remotes/origin's/feat/$(id)") {
          return { exitCode: 128, stdout: '', stderr: 'fatal: Needed a single revision' };
        }
        throw new Error(`unexpected git args: ${args.join(' ')}`);
      },
    });

    assert.equal(result.ok, false);
    assert.equal(result.issues[0]?.code, 'REMOTE_BRANCH_MISSING');
    assert.equal(result.issues[0]?.suggestedCommand, "git push -u 'origin'\\''s' 'feat/$(id)'");
  });

  test('rejects invalid git ref formats such as .., @{, HEAD, and .lock', async () => {
    for (const invalid of [
      'HEAD',
      'feat..bar',
      'feat/@{1}',
      'feat/a:b',
      'feat/a.lock',
      'feat//bar',
    ]) {
      const result = await runCloudGitPreflight({
        repoPath: '/repo',
        parentBranch: invalid,
        runGit: async () => {
          throw new Error('should not invoke git for invalid ref');
        },
      });
      assert.equal(result.ok, false, `expected ${invalid} to fail`);
      assert.equal(
        result.issues[0]?.code,
        'GIT_COMMAND_FAILED',
        `expected GIT_COMMAND_FAILED for ${invalid}`,
      );
    }
  });
});

describe('conflict-radar ReDoS resistance', () => {
  test('handles pathological wildcard segments in linear time without backtracking hang', () => {
    const start = Date.now();
    const result = patternsOverlap(`a${'*a'.repeat(25)}`, `${'a'.repeat(30)}b`);
    const elapsedMs = Date.now() - start;
    assert.equal(result, false);
    assert.ok(elapsedMs < 100, `expected <100ms, took ${elapsedMs}ms`);
    assert.equal(patternsOverlap('a*b*c', 'axxxbyyyc'), true);
    assert.equal(patternsOverlap('file?.ts', 'file?.ts'), true);
    assert.equal(patternsOverlap('file?.ts', 'fileA.ts'), false);
  });
});
