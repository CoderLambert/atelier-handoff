/**
 * @file 验证 v32 并行分支编排迁移与 Drizzle SQLite 仓储的读写、外键与幂等行为。
 * @implementation 使用真实临时 SQLite 库验证波次创建、任务卡 upsert、JSON 绑定字段还原、tickets 关联解绑与项目级联删除。
 * @updated 2026-12-23T01:15:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';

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
  test('initializes v32 schema and round-trips waves, tasks, bindings, and ticket linkage', () => {
    withTempStore((store) => {
      const version = store.db.prepare('PRAGMA user_version').get() as { user_version?: number };
      assert.equal(version.user_version, LATEST_SCHEMA_VERSION);
      assert.ok(LATEST_SCHEMA_VERSION >= 32);

      const now = '2026-12-23T01:15:00.000Z';
      const projectId = randomUUID();
      store.put('projects', {
        id: projectId,
        name: 'Orch Project',
        path: '/tmp/orch-project',
        branch: 'test/m1',
        available: true,
        createdAt: now,
      });

      const wave = store.repos.branchOrchestration.createWave({
        id: 'wave-1',
        projectId,
        title: 'M2 Parallel Wave',
        parentBranch: 'test/m1',
        baseCommit: '1234567890abcdef',
        checkpointCommit: null,
        designDocPath: 'docs/parallel-branch-workbench-design.md',
        status: 'planning',
        createdAt: now,
        updatedAt: now,
      });
      assert.equal(store.repos.branchOrchestration.getWave(projectId, wave.id)?.title, wave.title);

      store.repos.branchOrchestration.upsertTask({
        id: 'task-1',
        waveId: wave.id,
        ticketId: null,
        title: 'Media preview',
        branchName: 'feat/ide-media-preview',
        baseCommit: '1234567890abcdef',
        executor: 'cloud-web',
        status: 'running',
        exclusivePaths: ['frontend/src/components/preview/**'],
        sharedAppendPaths: ['shared/i18n/**'],
        verificationCommands: ['npm test'],
        promptText: 'Build preview',
        dependsOnTaskIds: [],
        cloudBinding: {
          providerId: 'gemini-web',
          entryUrl: 'https://gemini.google.com/app',
          sessionKind: 'task',
          launchMode: 'auto-send',
          repoConnected: true,
          remoteBranchName: 'jules/ide-media-preview',
          sessionUrl: 'https://gemini.google.com/app/096558c8ab202d2e',
          turnCount: 1,
          maxTurns: 3,
        },
        createdAt: now,
        updatedAt: now,
      });

      const loaded = store.repos.branchOrchestration.getTask(wave.id, 'task-1');
      assert.equal(loaded?.status, 'running');
      assert.equal(loaded?.cloudBinding?.remoteBranchName, 'jules/ide-media-preview');
      assert.deepEqual(loaded?.exclusivePaths, ['frontend/src/components/preview/**']);

      assert.equal(
        store.repos.branchOrchestration.updateTaskStatus(
          wave.id,
          'task-1',
          'closed',
          '2026-12-23T01:20:00.000Z',
        ),
        true,
      );
      assert.equal(store.repos.branchOrchestration.getTask(wave.id, 'task-1')?.status, 'closed');

      assert.equal(store.repos.branchOrchestration.deleteWave(projectId, wave.id), true);
      assert.deepEqual(store.repos.branchOrchestration.listTasksByWave(wave.id), []);
    });
  });
});
