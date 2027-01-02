/**
 * @file 使用真实临时 Git 仓库端到端验证 M3 单分支隔离验收（PreviewRunner）、多分支 Dry-Run 预合并、Checkpoint 安全合并与 git revert -m 1 回滚。
 * @implementation 在独立临时目录中创建 bare 远端、主工作区与完全隔离的托管 worktree 根目录，验证零主区污染、越界检测、冲突矩阵、脏树/已推送 fail-closed 拦截及服务/HTTP 闭环。
 * @updated 2027-01-02T12:15:00+08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  BranchTaskStatus,
  OrchestrationWave,
  OrchestrationWaveStatus,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { dryRunMergeWave } from '#server/modules/branch-orchestration/merge/dry-run.js';
import { mergeGithubMain } from '#server/modules/branch-orchestration/merge/github-main.js';
import type { GhCliRunner } from '#server/modules/git/index.js';
import { mergeWaveToParent } from '#server/modules/branch-orchestration/merge/execute.js';
import { rollbackWaveMerge } from '#server/modules/branch-orchestration/merge/rollback.js';
import { assertIsolatedWorktreeRoot } from '#server/modules/branch-orchestration/verification/isolated-exec.js';
import { runBranchPreviewVerification } from '#server/modules/branch-orchestration/verification/preview-runner.js';
import { createBranchOrchestrationService } from '#server/modules/branch-orchestration/service.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Atelier Test',
      GIT_AUTHOR_EMAIL: 'test@atelier.local',
      GIT_COMMITTER_NAME: 'Atelier Test',
      GIT_COMMITTER_EMAIL: 'test@atelier.local',
    },
  });
  return stdout.trim();
}

async function setupTempGitFixture() {
  const root = mkdtempSync(join(tmpdir(), 'atelier-m3-'));
  const remoteDir = join(root, 'origin.git');
  const repoDir = join(root, 'repo');
  const worktreeRoot = join(root, 'managed-worktrees');
  mkdirSync(remoteDir, { recursive: true });
  mkdirSync(repoDir, { recursive: true });
  mkdirSync(worktreeRoot, { recursive: true });

  await git(remoteDir, ['init', '--bare']);
  await git(repoDir, ['init', '-b', 'main']);
  await git(repoDir, ['remote', 'add', 'origin', remoteDir]);
  await git(repoDir, ['config', 'user.name', 'Atelier Test']);
  await git(repoDir, ['config', 'user.email', 'test@atelier.local']);

  mkdirSync(join(repoDir, 'src/a'), { recursive: true });
  mkdirSync(join(repoDir, 'src/b'), { recursive: true });
  writeFileSync(join(repoDir, 'README.md'), '# Base Repo\n', 'utf-8');
  writeFileSync(join(repoDir, 'src/a/mod.txt'), 'base-a\n', 'utf-8');
  writeFileSync(join(repoDir, 'src/b/mod.txt'), 'base-b\n', 'utf-8');
  writeFileSync(join(repoDir, 'package-lock.json'), '{"lockfileVersion":3,"v":1}\n', 'utf-8');
  await git(repoDir, ['add', '.']);
  await git(repoDir, ['commit', '-m', 'chore: initial base']);
  await git(repoDir, ['push', '-u', 'origin', 'main']);
  const baseCommit = await git(repoDir, ['rev-parse', 'HEAD']);

  // Create branch feat/a touching src/a/mod.txt
  await git(repoDir, ['checkout', '-b', 'feat/a', 'main']);
  writeFileSync(join(repoDir, 'src/a/mod.txt'), 'updated-a\n', 'utf-8');
  await git(repoDir, ['add', 'src/a/mod.txt']);
  await git(repoDir, ['commit', '-m', 'feat(a): update module a']);
  await git(repoDir, ['push', '-u', 'origin', 'feat/a']);

  // Create branch feat/b touching src/b/mod.txt
  await git(repoDir, ['checkout', '-b', 'feat/b', 'main']);
  writeFileSync(join(repoDir, 'src/b/mod.txt'), 'updated-b\n', 'utf-8');
  await git(repoDir, ['add', 'src/b/mod.txt']);
  await git(repoDir, ['commit', '-m', 'feat(b): update module b']);
  await git(repoDir, ['push', '-u', 'origin', 'feat/b']);

  // Create branch feat/conflict touching src/a/mod.txt (conflicts with feat/a) + out-of-scope README.md
  await git(repoDir, ['checkout', '-b', 'feat/conflict', 'main']);
  writeFileSync(join(repoDir, 'src/a/mod.txt'), 'conflicting-a\n', 'utf-8');
  writeFileSync(join(repoDir, 'README.md'), '# Unexpected edit\n', 'utf-8');
  await git(repoDir, ['add', '.']);
  await git(repoDir, ['commit', '-m', 'feat(conflict): conflicting edit']);
  await git(repoDir, ['push', '-u', 'origin', 'feat/conflict']);

  // Create remote-only branch `feat/remote-only` (deleted from local refs/heads after push)
  await git(repoDir, ['checkout', '-b', 'feat/remote-only', 'main']);
  writeFileSync(join(repoDir, 'src/a/remote.txt'), 'remote-only-change\n', 'utf-8');
  writeFileSync(join(repoDir, 'package-lock.json'), '{"lockfileVersion":3,"v":2}\n', 'utf-8');
  await git(repoDir, ['add', '.']);
  await git(repoDir, ['commit', '-m', 'feat(remote): remote-only branch with lockfile drift']);
  await git(repoDir, ['push', '-u', 'origin', 'feat/remote-only']);

  // Return main repo to main branch and delete local feat/remote-only so only origin has it
  await git(repoDir, ['checkout', 'main']);
  await git(repoDir, ['branch', '-D', 'feat/remote-only']);

  return {
    root,
    remoteDir,
    repoDir,
    worktreeRoot,
    baseCommit,
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

function createMemoryRepo(): BranchOrchestrationRepository {
  const events: ReturnType<BranchOrchestrationRepository['appendEvent']>[] = [];
  const waves = new Map<string, OrchestrationWave>();
  const tasks = new Map<string, BranchTaskCard>();
  return {
    createWave(wave) {
      waves.set(wave.id, { ...wave });
      return { ...wave };
    },
    createWaveWithTasks(wave, initialTasks) {
      waves.set(wave.id, { ...wave });
      for (const task of initialTasks) tasks.set(task.id, { ...task });
      return { wave: { ...wave }, tasks: initialTasks.map((t) => ({ ...t })) };
    },
    getWave(projectId, waveId) {
      const w = waves.get(waveId);
      return w && w.projectId === projectId ? { ...w } : undefined;
    },
    listActiveWaves() {
      return [...waves.values()].filter((w) => w.status !== 'archived');
    },
    listWavesByProject(projectId) {
      return [...waves.values()].filter((w) => w.projectId === projectId);
    },
    updateWaveBaseCommit(projectId, waveId, baseCommit, updatedAt) {
      const wave = waves.get(waveId);
      if (!wave || wave.projectId !== projectId) return false;
      waves.set(waveId, { ...wave, baseCommit, updatedAt });
      return true;
    },
    updateWaveStatus(
      projectId,
      waveId,
      status: OrchestrationWaveStatus,
      updatedAt,
      checkpointCommit,
      verifiedTaskIds,
    ) {
      for (const id of verifiedTaskIds ?? [])
        this.updateTaskStatus(waveId, id, 'merged', updatedAt);
      const w = waves.get(waveId);
      if (!w || w.projectId !== projectId) return false;
      waves.set(waveId, {
        ...w,
        status,
        updatedAt,
        checkpointCommit: checkpointCommit !== undefined ? checkpointCommit : w.checkpointCommit,
      });
      return true;
    },
    deleteWave(projectId, waveId) {
      const w = waves.get(waveId);
      if (!w || w.projectId !== projectId) return false;
      waves.delete(waveId);
      for (const [id, t] of tasks) {
        if (t.waveId === waveId) tasks.delete(id);
      }
      return true;
    },
    upsertTask(task) {
      tasks.set(task.id, { ...task });
      return { ...task };
    },
    listTasksByWave(waveId) {
      return [...tasks.values()].filter((t) => t.waveId === waveId);
    },
    getTask(waveId, taskId) {
      const t = tasks.get(taskId);
      return t && t.waveId === waveId ? { ...t } : undefined;
    },
    updateTaskStatus(waveId, taskId, status: BranchTaskStatus, updatedAt) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.set(taskId, { ...t, status, updatedAt });
      return true;
    },
    bindTaskTicket(waveId, taskId, ticketId, updatedAt) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.set(taskId, { ...t, ticketId, updatedAt });
      return true;
    },
    updateWaveCoordinatorSession(waveId, coordinatorSessionId, updatedAt) {
      const wave = waves.get(waveId);
      if (!wave) return false;
      waves.set(waveId, { ...wave, coordinatorSessionId, updatedAt });
      return true;
    },
    appendEvent(input) {
      const event = {
        id: events.length + 1,
        waveId: input.waveId,
        taskId: input.taskId ?? null,
        category: input.category,
        kind: input.kind,
        actor: input.actor,
        title: input.title,
        summary: input.summary ?? null,
        commitSha: input.commitSha ?? null,
        logStreamId: input.logStreamId ?? null,
        sessionId: input.sessionId ?? null,
        payload: input.payload,
        createdAt: input.createdAt,
      };
      events.unshift(event);
      return event;
    },
    listEventsByWave() {
      return { events, hasMore: false, nextBeforeId: null };
    },
    deleteTask(waveId, taskId) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.delete(taskId);
      return true;
    },
  };
}

describe('M3 PreviewRunner (isolated managed worktree verification)', () => {
  test('verifies a clean branch in an isolated out-of-repo worktree without touching main repo and cleans up', async () => {
    const fixture = await setupTempGitFixture();
    try {
      const res = await runBranchPreviewVerification({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        baseCommit: fixture.baseCommit,
        branchName: 'feat/a',
        exclusivePaths: ['src/a/**'],
        sharedAppendPaths: [],
        verificationCommands: [
          "node -e \"const fs = require('fs'); if (!fs.readFileSync('src/a/mod.txt', 'utf8').includes('updated-a')) process.exit(1); if (!process.env.ATELIER_DATA_DIR) process.exit(2); console.log('verified-a');\"",
        ],
      });

      assert.equal(res.ok, true);
      assert.deepEqual(res.changedFiles, ['src/a/mod.txt']);
      assert.deepEqual(res.outOfScopeFiles, []);
      assert.equal(res.lockfileChanged, false);
      assert.equal(res.commandResults.length, 1);
      assert.equal(res.commandResults[0]?.exitCode, 0);
      assert.match(res.commandResults[0]?.output ?? '', /verified-a/);

      // Main repo remains on main at baseCommit
      assert.equal(await git(fixture.repoDir, ['branch', '--show-current']), 'main');
      assert.equal(await git(fixture.repoDir, ['rev-parse', 'HEAD']), fixture.baseCommit);

      // Ephemeral preview worktree was cleaned up
      const dir = join(fixture.worktreeRoot, 'branch-orchestration');
      const remaining = existsSync(dir) ? readdirSync(dir) : [];
      assert.deepEqual(remaining, []);
    } finally {
      fixture.cleanup();
    }
  });

  test('detects out-of-scope file edits and rejects overlapping worktree root', async () => {
    const fixture = await setupTempGitFixture();
    try {
      await assert.rejects(
        () =>
          runBranchPreviewVerification({
            repoPath: fixture.repoDir,
            worktreeRoot: join(fixture.repoDir, '.worktrees'),
            baseCommit: fixture.baseCommit,
            branchName: 'feat/a',
            exclusivePaths: ['src/a/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
          }),
        (err: unknown) => err instanceof AppError && err.code === 'GIT_DIRECTORY_OVERLAP',
      );

      const res = await runBranchPreviewVerification({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        baseCommit: fixture.baseCommit,
        branchName: 'feat/conflict',
        exclusivePaths: ['src/a/**'],
        sharedAppendPaths: [],
        verificationCommands: [],
      });

      assert.equal(res.ok, false);
      assert.deepEqual(res.outOfScopeFiles, ['README.md']);
    } finally {
      fixture.cleanup();
    }
  });

  test('symlinks repo node_modules into preview worktree and diffs against latest parentBranch when provided', async () => {
    const fixture = await setupTempGitFixture();
    try {
      // Simulate existing repo node_modules (e.g. hoisted workspace deps).
      const nmDir = join(fixture.repoDir, 'node_modules', 'demo-pkg');
      mkdirSync(nmDir, { recursive: true });
      writeFileSync(join(nmDir, 'index.js'), 'module.exports = "ok";\n');

      // Advance main past stale fixture.baseCommit, then branch feat/after-advance off the new main.
      writeFileSync(join(fixture.repoDir, 'parent-only.txt'), 'parent-advance\n');
      await git(fixture.repoDir, ['add', 'parent-only.txt']);
      await git(fixture.repoDir, ['commit', '-m', 'advance parent branch']);
      await git(fixture.repoDir, ['checkout', '-b', 'feat/after-advance']);
      writeFileSync(join(fixture.repoDir, 'src/a/mod.txt'), 'after-advance-a\n');
      await git(fixture.repoDir, ['add', 'src/a/mod.txt']);
      await git(fixture.repoDir, ['commit', '-m', 'feat/after-advance']);
      await git(fixture.repoDir, ['checkout', 'main']);

      const res = await runBranchPreviewVerification({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        baseCommit: fixture.baseCommit, // intentionally stale
        parentBranch: 'main',
        branchName: 'feat/after-advance',
        fetchRemote: false,
        exclusivePaths: ['src/a/**'],
        sharedAppendPaths: [],
        verificationCommands: [
          "node -e \"const val = require('./node_modules/demo-pkg'); if (val !== 'ok') process.exit(1); console.log('nm-linked');\"",
        ],
      });

      assert.equal(res.ok, true);
      assert.deepEqual(res.changedFiles, ['src/a/mod.txt']);
      assert.deepEqual(res.outOfScopeFiles, []);
      assert.equal(res.commandResults[0]?.exitCode, 0);
      assert.equal(res.diffBase, await git(fixture.repoDir, ['rev-parse', 'main']));
      assert.match(res.commandResults[0]?.output ?? '', /nm-linked/);
      // Original repo node_modules remains intact after cleanup.
      assert.equal(existsSync(join(fixture.repoDir, 'node_modules', 'demo-pkg', 'index.js')), true);
    } finally {
      fixture.cleanup();
    }
  });
});

describe('M3 MergeCoordinator (Dry-Run Matrix, Checkpoint Merge, and Revert/Reset Rollback)', () => {
  test('dryRunMergeWave builds green matrix for clean branches and flags conflictedFiles without mutating main', async () => {
    const fixture = await setupTempGitFixture();
    try {
      const green = await dryRunMergeWave({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        parentBranch: 'main',
        targets: [
          { taskId: 't-a', branchName: 'feat/a' },
          { taskId: 't-b', branchName: 'feat/b' },
        ],
        runIntegrationCommands: [
          "node -e \"const fs = require('fs'); const a = fs.readFileSync('src/a/mod.txt','utf8'); const b = fs.readFileSync('src/b/mod.txt','utf8'); if (!a.includes('updated-a') || !b.includes('updated-b')) process.exit(1);\"",
        ],
      });
      assert.equal(green.ok, true);
      assert.equal(green.entries.length, 2);
      assert.equal(green.entries[0]?.ok, true);
      assert.equal(green.entries[1]?.ok, true);
      assert.equal(green.integrationResults[0]?.exitCode, 0);

      const conflict = await dryRunMergeWave({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        parentBranch: 'main',
        targets: [
          { taskId: 't-a', branchName: 'feat/a' },
          { taskId: 't-c', branchName: 'feat/conflict' },
        ],
      });
      assert.equal(conflict.ok, false);
      assert.equal(conflict.entries[0]?.ok, true);
      assert.equal(conflict.entries[1]?.ok, false);
      assert.deepEqual(conflict.entries[1]?.conflictedFiles, ['src/a/mod.txt']);

      // Main repo HEAD is untouched
      assert.equal(await git(fixture.repoDir, ['rev-parse', 'HEAD']), fixture.baseCommit);
    } finally {
      fixture.cleanup();
    }
  });

  test('mergeWaveToParent records checkpointCommit, merges cleanly, and rollbackWaveMerge reverts via git revert -m 1', async () => {
    const fixture = await setupTempGitFixture();
    try {
      // Dirty working tree must fail closed
      writeFileSync(join(fixture.repoDir, 'README.md'), '# dirty\n', 'utf-8');
      await assert.rejects(
        () =>
          mergeWaveToParent({
            repoPath: fixture.repoDir,
            worktreeRoot: fixture.worktreeRoot,
            parentBranch: 'main',
            targets: [{ taskId: 't-a', branchName: 'feat/a' }],
          }),
        (err: unknown) => err instanceof AppError && err.code === 'GIT_WORKTREE_DIRTY',
      );
      await git(fixture.repoDir, ['checkout', '--', 'README.md']);

      const merged = await mergeWaveToParent({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        parentBranch: 'main',
        targets: [
          { taskId: 't-a', branchName: 'feat/a' },
          { taskId: 't-b', branchName: 'feat/b' },
        ],
      });

      assert.equal(merged.ok, true);
      assert.equal(merged.checkpointCommit, fixture.baseCommit);
      assert.equal(merged.mergeCommits.length, 2);
      assert.notEqual(merged.headCommit, fixture.baseCommit);

      // Push merged main so reset is blocked while revert succeeds
      await git(fixture.repoDir, ['push', 'origin', 'main']);

      await assert.rejects(
        () =>
          rollbackWaveMerge({
            repoPath: fixture.repoDir,
            parentBranch: 'main',
            checkpointCommit: merged.checkpointCommit,
            strategy: 'reset',
            confirmReset: true,
          }),
        (err: unknown) => err instanceof AppError && err.code === 'GIT_RESET_BLOCKED_PUSHED',
      );

      const reverted = await rollbackWaveMerge({
        repoPath: fixture.repoDir,
        parentBranch: 'main',
        checkpointCommit: merged.checkpointCommit,
        strategy: 'revert',
      });

      assert.equal(reverted.strategy, 'revert');
      assert.equal(reverted.revertedCommits.length, 2);
      const diffAgainstCheckpoint = await git(fixture.repoDir, [
        'diff',
        merged.checkpointCommit,
        'HEAD',
      ]);
      assert.equal(diffAgainstCheckpoint, '');
    } finally {
      fixture.cleanup();
    }
  });

  test('mergeWaveToParent and rollbackWaveMerge read global Git identity when local repo config omits user.name/email', async () => {
    const fixture = await setupTempGitFixture();
    const prevGlobalConfig = process.env.GIT_CONFIG_GLOBAL;
    const globalConfigPath = join(fixture.root, 'global.gitconfig');
    const emptyGlobalConfigPath = join(fixture.root, 'empty.gitconfig');
    try {
      await git(fixture.repoDir, ['config', '--local', '--unset', 'user.name']);
      await git(fixture.repoDir, ['config', '--local', '--unset', 'user.email']);

      // Missing identity in both local and global config must fail fast with GIT_COMMIT_IDENTITY
      writeFileSync(emptyGlobalConfigPath, '', 'utf-8');
      process.env.GIT_CONFIG_GLOBAL = emptyGlobalConfigPath;
      await assert.rejects(
        () =>
          mergeWaveToParent({
            repoPath: fixture.repoDir,
            worktreeRoot: fixture.worktreeRoot,
            parentBranch: 'main',
            targets: [{ taskId: 't-a', branchName: 'feat/a' }],
          }),
        (err: unknown) => err instanceof AppError && err.code === 'GIT_COMMIT_IDENTITY',
      );

      // Global-only identity must allow both real merge and revert rollback
      writeFileSync(
        globalConfigPath,
        '[user]\n\tname = Global Dev\n\temail = global@atelier.local\n',
        'utf-8',
      );
      process.env.GIT_CONFIG_GLOBAL = globalConfigPath;

      const merged = await mergeWaveToParent({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        parentBranch: 'main',
        targets: [{ taskId: 't-a', branchName: 'feat/a' }],
      });
      assert.equal(merged.ok, true);
      assert.equal(merged.mergeCommits.length, 1);

      const mergeAuthor = await git(fixture.repoDir, ['log', '-1', '--format=%an <%ae>']);
      assert.equal(mergeAuthor, 'Global Dev <global@atelier.local>');

      const reverted = await rollbackWaveMerge({
        repoPath: fixture.repoDir,
        parentBranch: 'main',
        checkpointCommit: merged.checkpointCommit,
        strategy: 'revert',
      });
      assert.equal(reverted.revertedCommits.length, 1);

      const revertAuthor = await git(fixture.repoDir, ['log', '-1', '--format=%an <%ae>']);
      assert.equal(revertAuthor, 'Global Dev <global@atelier.local>');
    } finally {
      if (prevGlobalConfig === undefined) {
        delete process.env.GIT_CONFIG_GLOBAL;
      } else {
        process.env.GIT_CONFIG_GLOBAL = prevGlobalConfig;
      }
      fixture.cleanup();
    }
  });
});

describe('BranchOrchestrationService M3 lifecycle integration', () => {
  test('verifies tasks, blocks merging unverified tasks, merges verified tasks with checkpoint, and rolls back', async () => {
    const fixture = await setupTempGitFixture();
    try {
      const repo = createMemoryRepo();
      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
      });

      const created = await service.createWave({
        projectId: 'proj-m3',
        title: 'M3 E2E Wave',
        parentBranch: 'main',
        tasks: [
          {
            id: 't-a',
            title: 'Feature A',
            branchName: 'feat/a',
            executor: 'cloud-web',
            exclusivePaths: ['src/a/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'Build A',
            dependsOnTaskIds: [],
          },
          {
            id: 't-b',
            title: 'Feature B',
            branchName: 'feat/b',
            executor: 'cloud-web',
            exclusivePaths: ['src/b/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'Build B',
            dependsOnTaskIds: [],
          },
        ],
      });

      // Merging before verification must fail closed
      await assert.rejects(
        () => service.mergeWave('proj-m3', created.wave.id, {}),
        (err: unknown) => err instanceof AppError && err.code === 'BRANCH_NO_VERIFIED_TASKS',
      );

      const vA = await service.verifyTask('proj-m3', created.wave.id, 't-a', {});
      assert.equal(vA.ok, true);
      assert.equal(vA.task.status, 'verified');
      assert.equal(vA.task.gitState?.latestCommit, vA.headCommit);

      const vB = await service.verifyTask('proj-m3', created.wave.id, 't-b', {});
      assert.equal(vB.ok, true);
      assert.equal(vB.task.status, 'verified');

      const dryRun = await service.dryRunMergeWave('proj-m3', created.wave.id, {});
      assert.equal(dryRun.ok, true);
      assert.equal(dryRun.entries.length, 2);

      const merged = await service.mergeWave('proj-m3', created.wave.id, {});
      assert.equal(merged.ok, true);
      assert.equal(merged.detail.wave.status, 'merged');
      assert.equal(merged.detail.wave.checkpointCommit, fixture.baseCommit);
      assert.equal(
        merged.detail.tasks.every((t) => t.status === 'merged'),
        true,
      );

      const rolledBack = await service.rollbackWaveMerge('proj-m3', created.wave.id, {
        strategy: 'revert',
      });
      assert.equal(rolledBack.strategy, 'revert');
      assert.equal(rolledBack.detail.wave.status, 'active');
      assert.equal(rolledBack.detail.wave.checkpointCommit, null);
      assert.equal(
        rolledBack.detail.tasks.every((task) => task.status === 'verified'),
        true,
      );
    } finally {
      fixture.cleanup();
    }
  });
});

describe('M3 review remediation failure paths', () => {
  test('fetches remote-only branch (not present in local refs/heads), detects lockfileChanged, isolates env, and cleans up on failing command', async () => {
    const fixture = await setupTempGitFixture();
    process.env.ATELIER_TEST_SECRET_TOKEN = 'super-secret-value';
    try {
      const okRes = await runBranchPreviewVerification({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        baseCommit: fixture.baseCommit,
        branchName: 'feat/remote-only',
        exclusivePaths: ['src/a/**', 'package-lock.json'],
        sharedAppendPaths: [],
        verificationCommands: [
          `node -e "if (process.env.ATELIER_TEST_SECRET_TOKEN) process.exit(9); console.log('env-clean');"`,
        ],
      });
      assert.equal(okRes.ok, true);
      assert.equal(okRes.lockfileChanged, true);
      assert.deepEqual(okRes.outOfScopeFiles, []);

      const failRes = await runBranchPreviewVerification({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        baseCommit: fixture.baseCommit,
        branchName: 'feat/remote-only',
        exclusivePaths: ['src/a/**', 'package-lock.json'],
        sharedAppendPaths: [],
        verificationCommands: [`node -e "console.error('boom-failure'); process.exit(2);"`],
      });
      assert.equal(failRes.ok, false);
      assert.equal(failRes.commandResults[0]?.exitCode, 2);
      assert.match(failRes.commandResults[0]?.output ?? '', /boom-failure/);

      const dir = join(fixture.worktreeRoot, 'branch-orchestration');
      const remaining = existsSync(dir) ? readdirSync(dir) : [];
      assert.deepEqual(remaining, []);
    } finally {
      delete process.env.ATELIER_TEST_SECRET_TOKEN;
      fixture.cleanup();
    }
  });

  test('rejects wrong checked-out branch on merge and requires confirmReset=true for reset rollback', async () => {
    const fixture = await setupTempGitFixture();
    try {
      await git(fixture.repoDir, ['checkout', 'feat/a']);
      await assert.rejects(
        () =>
          mergeWaveToParent({
            repoPath: fixture.repoDir,
            worktreeRoot: fixture.worktreeRoot,
            parentBranch: 'main',
            targets: [{ taskId: 't-b', branchName: 'feat/b' }],
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'GIT_PARENT_BRANCH_NOT_CHECKED_OUT',
      );
      await git(fixture.repoDir, ['checkout', 'main']);

      const merged = await mergeWaveToParent({
        repoPath: fixture.repoDir,
        worktreeRoot: fixture.worktreeRoot,
        parentBranch: 'main',
        targets: [{ taskId: 't-a', branchName: 'feat/a' }],
      });
      await assert.rejects(
        () =>
          rollbackWaveMerge({
            repoPath: fixture.repoDir,
            parentBranch: 'main',
            checkpointCommit: merged.checkpointCommit,
            strategy: 'reset',
          }),
        (err: unknown) => err instanceof AppError && err.code === 'GIT_RESET_CONFIRM_REQUIRED',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('rejects non-existent worktreeRoot under a symlinked repo ancestor and preserves prior checkpointCommit on failed follow-up merge', async () => {
    const fixture = await setupTempGitFixture();
    try {
      const linkPath = join(fixture.root, 'repo-symlink');
      symlinkSync(fixture.repoDir, linkPath);
      assert.throws(
        () => assertIsolatedWorktreeRoot(fixture.repoDir, join(linkPath, 'nonexistent-wt')),
        (err: unknown) => err instanceof AppError && err.code === 'GIT_DIRECTORY_OVERLAP',
      );

      // Merge Task A cleanly (records checkpointCommit = fixture.baseCommit),
      // then verify Task C (conflicting with Task A) and attempt follow-up merge -> must preserve checkpointCommit.
      const repo = createMemoryRepo();
      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
      });

      const created = await service.createWave({
        projectId: 'proj-cp',
        title: 'Checkpoint Preservation Wave',
        parentBranch: 'main',
        tasks: [
          {
            title: 'Task A',
            branchName: 'feat/a',
            executor: 'local-worktree',
            exclusivePaths: ['src/a/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'a',
            dependsOnTaskIds: [],
          },
          {
            title: 'Task Conflict',
            branchName: 'feat/conflict',
            executor: 'local-worktree',
            exclusivePaths: ['src/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'conflict',
            dependsOnTaskIds: [],
          },
        ],
      });
      const taskA = created.tasks.find((t) => t.branchName === 'feat/a')!;
      const taskConflict = created.tasks.find((t) => t.branchName === 'feat/conflict')!;

      await service.verifyTask('proj-cp', created.wave.id, taskA.id, { fetchRemote: false });
      const firstMerge = await service.mergeWave('proj-cp', created.wave.id, {
        taskIds: [taskA.id],
      });
      assert.equal(firstMerge.detail.wave.checkpointCommit, fixture.baseCommit);

      await service.verifyTask('proj-cp', created.wave.id, taskConflict.id, { fetchRemote: false });
      await assert.rejects(
        () =>
          service.mergeWave('proj-cp', created.wave.id, {
            taskIds: [taskConflict.id],
            allowNonVerified: true,
          }),
        (err: unknown) => err instanceof AppError && err.code === 'BRANCH_MERGE_CONFLICT',
      );

      const afterFailedSecondMerge = service.getWaveDetail('proj-cp', created.wave.id);
      assert.equal(afterFailedSecondMerge.wave.checkpointCommit, fixture.baseCommit);
    } finally {
      fixture.cleanup();
    }
  });
});

test('main PR pins verified heads, rejects drift and conflicts, retries the same pending PR', async () => {
  const fixture = await setupTempGitFixture();
  try {
    const repo = createMemoryRepo();
    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => fixture.repoDir,
      resolveWorktreeRoot: () => fixture.worktreeRoot,
    });
    const projectId = 'proj-m3';
    const { wave } = await service.createWave({
      projectId,
      title: 'PR',
      parentBranch: 'main',
      tasks: ['a', 'b'].map((id) => ({
        id,
        title: id,
        branchName: 'feat/' + id,
        executor: 'cloud-web',
        exclusivePaths: ['src/' + id + '/**'],
        sharedAppendPaths: [],
        verificationCommands: [],
        promptText: 'Build',
        dependsOnTaskIds: [],
      })),
    });
    const a = await service.verifyTask(projectId, wave.id, 'a', {});
    await assert.rejects(service.mergeWave(projectId, wave.id, { target: 'github-main' }), /验收/);
    const b = await service.verifyTask(projectId, wave.id, 'b', {});
    await assert.rejects(
      service.mergeWave(projectId, wave.id, { target: 'github-main', taskIds: ['a'] }),
      /整波/,
    );
    await git(fixture.repoDir, [
      'remote',
      'set-url',
      'origin',
      'https://github.com/example/demo.git',
    ]);
    let phase = 'drift',
      branch = '',
      created = 0,
      merged = false;
    const head = 'c'.repeat(40);
    const runner: GhCliRunner = async (args) => {
      const path = args[3]?.replace('repos/example/demo/', '');
      const field = (name: string) =>
        args.find((x) => x.startsWith(name + '='))?.slice(name.length + 1);
      const ok = (data: unknown) => ({ exitCode: 0, stdout: JSON.stringify(data), stderr: '' });
      const blocked = { exitCode: 1, stdout: '', stderr: 'blocked' };
      const pull = () => ({
        number: 42,
        head: { ref: branch, sha: head, repo: { full_name: 'example/demo' } },
        base: { ref: 'main' },
        state: merged ? 'closed' : 'open',
        merged_at: merged ? 'now' : null,
        merge_commit_sha: merged ? 'd'.repeat(40) : null,
      });
      if (path === 'git/ref/heads/main') return ok({ object: { sha: fixture.baseCommit } });
      if (path === 'git/ref/heads/feat/a') return ok({ object: { sha: a.headCommit } });
      if (path === 'git/ref/heads/feat/b')
        return ok({ object: { sha: phase === 'drift' ? head : b.headCommit } });
      if (path === 'compare/' + fixture.baseCommit + '...' + a.headCommit)
        return ok({
          merge_base_commit: { sha: phase === 'unexpected' ? head : fixture.baseCommit },
        });
      if (path === 'git/refs') {
        branch = field('ref')?.slice(11) ?? '';
        assert.match(branch, /^git\/wave\/feat\//);
        return ok({});
      }
      if (path === 'merges') {
        assert.equal(field('base'), branch);
        if (phase === 'conflict') return blocked;
        if (field('head') === a.headCommit) return ok({ sha: a.headCommit, parents: [] });
        assert.equal(field('head'), b.headCommit);
        return ok({ sha: head, parents: [{ sha: a.headCommit }, { sha: b.headCommit }] });
      }
      if (path === 'git/ref/heads/' + branch) return ok({ object: { sha: head } });
      if (path === 'pulls' && args[5] === 'GET') return ok(created ? [pull()] : []);
      if (path === 'pulls') {
        created++;
        assert.equal(field('base'), 'main');
        return ok(pull());
      }
      if (path === 'pulls/42') return ok(pull());
      if (path === 'pulls/42/merge') {
        assert.equal(field('sha'), head);
        merged = phase === 'pass';
        return merged ? ok({}) : blocked;
      }
      throw new Error('unexpected ' + path);
    };
    const run = () =>
      mergeGithubMain(
        {
          repo,
          detail: () => service.getWaveDetail(projectId, wave.id),
          now: () => new Date().toISOString(),
        },
        projectId,
        wave.id,
        fixture.repoDir,
        undefined,
        runner,
      );
    await assert.rejects(run(), /远端提交/);
    phase = 'conflict';
    await assert.rejects(run(), /集成失败/);
    phase = 'unexpected';
    await assert.rejects(run(), /额外提交/);
    phase = 'pending';
    const pending = await run();
    assert.equal(pending.ok, false);
    assert.equal(pending.prUrl, 'https://github.com/example/demo/pull/42');
    assert.ok(pending.detail.tasks.every((t) => t.status === 'verified'));
    phase = 'pass';
    const result = await run();
    assert.equal(created, 1);
    assert.equal(result.detail.wave.status, 'merged');
    assert.ok(result.detail.tasks.every((t) => t.status === 'merged'));
    assert.ok(!result.detail.wave.checkpointCommit);
    assert.equal(await git(fixture.repoDir, ['rev-parse', 'HEAD']), fixture.baseCommit);
  } finally {
    fixture.cleanup();
  }
});
