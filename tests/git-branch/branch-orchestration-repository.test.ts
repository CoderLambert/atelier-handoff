/**
 * @file 验证 v32 并行分支编排迁移与 Drizzle SQLite 仓储的读写、外键、冲突防护与排序行为。
 * @implementation 使用真实临时 SQLite 库验证波次创建与排序、状态/checkpoint 更新、任务卡 upsert、跨波次 ID 冲突与重复分支拦截、tickets 关联解绑与 ON DELETE SET NULL、以及项目级联删除。
 * @updated 2027-01-02T03:23:51+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';
import { AppError } from '#shared/errors.js';

function withTempStore(run: (store: Store) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-branch-orch-'));
  const store = new Store(dir);
  try {
    run(store);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('branchOrchestrationRepository (SQLite v32)', () => {
  test('initializes v32 schema, round-trips waves/tasks, enforces uniqueness & wave ownership, and handles ticket FK set-null', () => {
    withTempStore((store) => {
      const version = store.db.prepare('PRAGMA user_version').get() as { user_version?: number };
      assert.equal(version.user_version, LATEST_SCHEMA_VERSION);
      assert.ok(LATEST_SCHEMA_VERSION >= 32);

      const now = '2026-12-23T01:15:00.000Z';
      const later = '2026-12-23T01:25:00.000Z';
      const projectId = randomUUID();
      store.put('projects', {
        id: projectId,
        name: 'Orch Project',
        path: '/tmp/orch-project',
        branch: 'test/m1',
        available: true,
        createdAt: now,
      });

      const wave1 = store.repos.branchOrchestration.createWave({
        id: 'wave-1',
        projectId,
        title: 'M2 Parallel Wave 1',
        parentBranch: 'test/m1',
        baseCommit: '1234567890abcdef',
        checkpointCommit: null,
        designDocPath: 'docs/parallel-branch-workbench-design.md',
        status: 'planning',
        createdAt: now,
        updatedAt: now,
      });
      const wave2 = store.repos.branchOrchestration.createWave({
        id: 'wave-2',
        projectId,
        title: 'M2 Parallel Wave 2',
        parentBranch: 'test/m1',
        baseCommit: '1234567890abcdef',
        checkpointCommit: null,
        designDocPath: null,
        status: 'active',
        createdAt: now,
        updatedAt: later,
      });

      assert.deepEqual(
        store.repos.branchOrchestration.listWavesByProject(projectId).map((w) => w.id),
        ['wave-2', 'wave-1'],
      );

      assert.equal(
        store.repos.branchOrchestration.updateWaveStatus(
          projectId,
          wave1.id,
          'verifying',
          '2026-12-23T01:30:00.000Z',
          'fedcba0987654321',
        ),
        true,
      );
      const updatedWave1 = store.repos.branchOrchestration.getWave(projectId, wave1.id);
      assert.equal(updatedWave1?.status, 'verifying');
      assert.equal(updatedWave1?.checkpointCommit, 'fedcba0987654321');
      assert.deepEqual(
        store.repos.branchOrchestration.listWavesByProject(projectId).map((w) => w.id),
        ['wave-1', 'wave-2'],
      );

      const task1 = {
        id: 'task-1',
        waveId: wave1.id,
        ticketId: null,
        title: 'Media preview',
        branchName: 'feat/ide-media-preview',
        baseCommit: '1234567890abcdef',
        executor: 'cloud-web' as const,
        status: 'running' as const,
        exclusivePaths: ['frontend/src/components/preview/**'],
        sharedAppendPaths: ['shared/i18n/**'],
        verificationCommands: ['npm test'],
        promptText: 'Build preview',
        dependsOnTaskIds: [],
        cloudBinding: {
          providerId: 'gemini-web',
          entryUrl: 'https://gemini.google.com/app',
          sessionKind: 'task' as const,
          launchMode: 'auto-send' as const,
          repoConnected: true,
          remoteBranchName: 'jules/ide-media-preview',
          sessionUrl: 'https://gemini.google.com/app/096558c8ab202d2e',
          turnCount: 1,
          maxTurns: 3,
        },
        createdAt: now,
        updatedAt: now,
      };
      store.repos.branchOrchestration.upsertTask(task1);

      // Guard: upserting same task id under a different waveId must throw 409 AppError.
      assert.throws(
        () =>
          store.repos.branchOrchestration.upsertTask({
            ...task1,
            waveId: wave2.id,
          }),
        (error: unknown) =>
          error instanceof AppError &&
          error.code === 'BRANCH_TASK_WAVE_MISMATCH' &&
          error.status === 409,
      );

      // Guard: duplicate (waveId, branchName) with a different id must throw 409 AppError.
      assert.throws(
        () =>
          store.repos.branchOrchestration.upsertTask({
            ...task1,
            id: 'task-dup-branch',
          }),
        (error: unknown) =>
          error instanceof AppError &&
          error.code === 'BRANCH_TASK_DUPLICATE_BRANCH' &&
          error.status === 409,
      );

      // Ticket linkage & ON DELETE SET NULL
      const repo = store.repos.branchOrchestration;
      repo.updateTaskStatus(wave1.id, task1.id, 'verified', later);
      assert.throws(
        () =>
          repo.updateWaveStatus(projectId, wave1.id, 'merged', later, null, [task1.id, 'missing']),
        /任务已变化/,
      );
      assert.equal(repo.getWave(projectId, wave1.id)?.status, 'verifying');
      assert.equal(repo.getTask(wave1.id, task1.id)?.status, 'verified');
      assert.ok(repo.updateWaveStatus(projectId, wave1.id, 'merged', later, null, [task1.id]));
      assert.equal(repo.getTask(wave1.id, task1.id)?.status, 'merged');
      const ticketId = randomUUID();
      store.repos.tickets.saveTicket({
        id: ticketId,
        seq: 1,
        code: 'TKT-1',
        title: 'Linked Ticket',
        description: 'Track branch task',
        projectId,
        baseBranch: 'test/m1',
        branch: 'feat/ide-media-preview',
        useWorktree: false,
        worktreeId: null,
        worktreeCleaned: false,
        status: 'in_progress',
        attentionKind: null,
        skipPlan: false,
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      });
      assert.equal(
        store.repos.branchOrchestration.bindTaskTicket(wave1.id, 'task-1', ticketId, later),
        true,
      );
      assert.equal(store.repos.branchOrchestration.getTask(wave1.id, 'task-1')?.ticketId, ticketId);
      store.db.prepare('DELETE FROM tickets WHERE id = ?').run(ticketId);
      assert.equal(store.repos.branchOrchestration.getTask(wave1.id, 'task-1')?.ticketId, null);

      assert.equal(
        store.repos.branchOrchestration.updateTaskStatus(wave1.id, 'task-1', 'closed', later),
        true,
      );
      assert.equal(store.repos.branchOrchestration.getTask(wave1.id, 'task-1')?.status, 'closed');

      // Atomic createWaveWithTasks rolls back wave if duplicate branch task fails inside transaction.
      const atomicWave = {
        ...wave1,
        id: 'wave-atomic-rollback',
        title: 'Atomic Rollback Wave',
      };
      assert.throws(
        () =>
          store.repos.branchOrchestration.createWaveWithTasks(atomicWave, [
            { ...task1, id: 'atomic-t1', waveId: atomicWave.id, branchName: 'feat/dup' },
            { ...task1, id: 'atomic-t2', waveId: atomicWave.id, branchName: 'feat/dup' },
          ]),
        (error: unknown) =>
          error instanceof AppError &&
          error.code === 'BRANCH_TASK_DUPLICATE_BRANCH' &&
          error.status === 409,
      );
      assert.equal(store.repos.branchOrchestration.getWave(projectId, atomicWave.id), undefined);
      assert.deepEqual(store.repos.branchOrchestration.listTasksByWave(atomicWave.id), []);

      assert.equal(store.repos.branchOrchestration.deleteWave(projectId, wave1.id), true);
      assert.deepEqual(store.repos.branchOrchestration.listTasksByWave(wave1.id), []);
    });
  });
});
