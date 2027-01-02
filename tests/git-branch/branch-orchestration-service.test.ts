/**
 * @file 验证 BranchOrchestrationService 与 HTTP 路由的波次创建、冲突拦截、Preflight 门禁、云端批量发射回写及跨项目隔离。
 * @implementation 验证波次持久化、项目隔离、同批草稿恢复与模型选择失败后的后续预填。覆盖排队版本和并发冲突。核验旧标签恢复。覆盖同页单项重试及版本边界。
 * @updated 2027-01-02T14:50:58+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, test } from 'node:test';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  BranchTaskStatus,
  GitPreflightResult,
  OrchestrationWave,
  OrchestrationWaveStatus,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { createBranchOrchestrationService } from '#server/modules/branch-orchestration/service.js';
import { createBranchOrchestrationRoutes } from '#server/http/branch-orchestration/routes.js';

function createMemoryRepo(): BranchOrchestrationRepository {
  const waves = new Map<string, OrchestrationWave>();
  const tasks = new Map<string, BranchTaskCard>();

  return {
    createWave(wave) {
      waves.set(wave.id, { ...wave });
      return { ...wave };
    },
    createWaveWithTasks(wave, initialTasks) {
      const waveSnapshot = new Map(waves);
      const taskSnapshot = new Map(tasks);
      try {
        waves.set(wave.id, { ...wave });
        const saved: BranchTaskCard[] = [];
        for (const task of initialTasks) {
          const existing = tasks.get(task.id);
          if (existing && existing.waveId !== task.waveId) {
            throw new AppError('BRANCH_TASK_WAVE_MISMATCH', 'wave mismatch', 409);
          }
          for (const other of tasks.values()) {
            if (
              other.waveId === task.waveId &&
              other.branchName === task.branchName &&
              other.id !== task.id
            ) {
              throw new AppError('BRANCH_TASK_DUPLICATE_BRANCH', 'duplicate branch', 409);
            }
          }
          tasks.set(task.id, { ...task });
          saved.push({ ...task });
        }
        return { wave: { ...wave }, tasks: saved };
      } catch (error) {
        waves.clear();
        for (const [k, v] of waveSnapshot) waves.set(k, v);
        tasks.clear();
        for (const [k, v] of taskSnapshot) tasks.set(k, v);
        throw error;
      }
    },
    getWave(projectId, waveId) {
      const w = waves.get(waveId);
      return w && w.projectId === projectId ? { ...w } : undefined;
    },
    listActiveWaves() {
      return [...waves.values()].filter((w) => w.status !== 'archived');
    },
    listWavesByProject(projectId) {
      return [...waves.values()]
        .filter((w) => w.projectId === projectId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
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
    ) {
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
      for (const [id, task] of tasks) {
        if (task.waveId === waveId) tasks.delete(id);
      }
      return true;
    },
    upsertTask(task) {
      const existing = tasks.get(task.id);
      if (existing && existing.waveId !== task.waveId) {
        throw new AppError('BRANCH_TASK_WAVE_MISMATCH', 'wave mismatch', 409);
      }
      for (const other of tasks.values()) {
        if (
          other.waveId === task.waveId &&
          other.branchName === task.branchName &&
          other.id !== task.id
        ) {
          throw new AppError('BRANCH_TASK_DUPLICATE_BRANCH', 'duplicate branch', 409);
        }
      }
      tasks.set(task.id, { ...task });
      return { ...task };
    },
    listTasksByWave(waveId) {
      return [...tasks.values()]
        .filter((t) => t.waveId === waveId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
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
      return {
        id: 1,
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
    },
    listEventsByWave() {
      return { events: [], hasMore: false, nextBeforeId: null };
    },
    deleteTask(waveId, taskId) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.delete(taskId);
      return true;
    },
  };
}

const cleanPreflight: GitPreflightResult = {
  ok: true,
  parentBranch: 'test/m1',
  remoteRef: 'origin/test/m1',
  localHead: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  remoteHead: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  aheadCount: 0,
  behindCount: 0,
  issues: [],
};

describe('createBranchOrchestrationService', () => {
  test('creates wave with resolved baseCommit, marks conflicting tasks conflict_blocked, and isolates across projects', async () => {
    const repo = createMemoryRepo();
    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: (projectId) => (projectId === 'proj-1' ? '/repo/proj-1' : null),
      resolveBaseCommit: async () => '1234567890abcdef1234567890abcdef12345678',
      runPreflight: async () => cleanPreflight,
    });

    await assert.rejects(
      () =>
        service.createWave({
          projectId: 'proj-missing',
          title: 'Missing',
          parentBranch: 'main',
          tasks: [],
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PROJECT_NOT_FOUND' && err.status === 404,
    );

    const detail = await service.createWave({
      projectId: 'proj-1',
      title: 'M2 Parallel Wave',
      parentBranch: 'test/m1',
      designDocPath: 'docs/parallel-branch-workbench-design.md',
      tasks: [
        {
          id: 'task-a',
          title: 'Task A',
          branchName: 'feat/a',
          executor: 'cloud-web',
          exclusivePaths: ['frontend/src/shared/**'],
          sharedAppendPaths: ['shared/i18n/**'],
          verificationCommands: ['npm test'],
          promptText: 'Build A',
          dependsOnTaskIds: [],
        },
        {
          id: 'task-b',
          title: 'Task B',
          branchName: 'feat/b',
          executor: 'cloud-web',
          exclusivePaths: ['frontend/src/shared/panel.tsx'],
          sharedAppendPaths: [],
          verificationCommands: ['npm test'],
          promptText: 'Build B',
          dependsOnTaskIds: [],
        },
      ],
    });

    assert.equal(detail.wave.baseCommit, '1234567890abcdef1234567890abcdef12345678');
    assert.equal(detail.conflicts.length, 1);
    assert.equal(detail.tasks[0]?.status, 'conflict_blocked');
    assert.equal(detail.tasks[1]?.status, 'conflict_blocked');

    assert.throws(
      () => service.getWaveDetail('proj-other', detail.wave.id),
      (err: unknown) =>
        err instanceof AppError && err.code === 'BRANCH_WAVE_NOT_FOUND' && err.status === 404,
    );
  });

  test('launchCloudTasks fails closed on path conflict and git preflight failure before invoking browser launcher', async () => {
    const repo = createMemoryRepo();
    let launchCalled = false;
    let preflightResult: GitPreflightResult = {
      ...cleanPreflight,
      ok: false,
      aheadCount: 2,
      issues: [
        {
          code: 'LOCAL_AHEAD_OF_REMOTE',
          message: '本地领先远端 2 个提交',
          suggestedCommand: 'git push origin test/m1',
        },
      ],
    };

    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/repo/proj-1',
      resolveBaseCommit: async () => '1234567890abcdef1234567890abcdef12345678',
      runPreflight: async () => preflightResult,
      launchCloudBatch: async () => {
        launchCalled = true;
        return [];
      },
    });

    const conflicted = await service.createWave({
      projectId: 'proj-1',
      title: 'Conflicted Wave',
      parentBranch: 'test/m1',
      tasks: [
        {
          id: 'task-a',
          title: 'A',
          branchName: 'feat/a',
          executor: 'cloud-web',
          exclusivePaths: ['src/a.ts'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'Do A',
          dependsOnTaskIds: [],
        },
        {
          id: 'task-b',
          title: 'B',
          branchName: 'feat/b',
          executor: 'cloud-web',
          exclusivePaths: ['src/a.ts'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'Do B',
          dependsOnTaskIds: [],
        },
      ],
    });

    await assert.rejects(
      () =>
        service.launchCloudTasks('proj-1', conflicted.wave.id, {
          providerId: 'gemini-web',
          sessionKind: 'task',
          mode: 'prefill',
          staggerMs: 0,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'BRANCH_PATH_CONFLICT' && err.status === 409,
    );
    assert.equal(launchCalled, false);

    // Fix conflict by closing task-b, now preflight must block!
    service.updateTaskStatus('proj-1', conflicted.wave.id, 'task-b', 'closed');
    await assert.rejects(
      () =>
        service.launchCloudTasks('proj-1', conflicted.wave.id, {
          providerId: 'gemini-web',
          sessionKind: 'task',
          mode: 'prefill',
          staggerMs: 0,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'BRANCH_GIT_PREFLIGHT_FAILED' && err.status === 409,
    );
    assert.equal(launchCalled, false);

    // Now preflight passes -> launcher executes and updates cloudBinding + status.
    preflightResult = cleanPreflight;
    const tabUuid = '11111111-1111-4111-8111-111111111111';
    const service2 = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/repo/proj-1',
      resolveBaseCommit: async () => '1234567890abcdef1234567890abcdef12345678',
      runPreflight: async () => cleanPreflight,
      launchCloudBatch: async (items) =>
        items.map((item) => ({
          branchName: item.branchName,
          providerId: 'gemini-web',
          status: 'sent' as const,
          tabId: tabUuid,
          sessionUrl: 'https://gemini.google.com/app/session-123',
          promptText: item.promptText,
          message: '已自动发送并捕获会话链接。',
        })),
    });

    const launched = await service2.launchCloudTasks('proj-1', conflicted.wave.id, {
      providerId: 'gemini-web',
      sessionKind: 'task',
      mode: 'auto-send',
      staggerMs: 0,
    });

    assert.equal(launched.results.length, 1);
    const updatedTaskA = launched.detail.tasks.find((t) => t.id === 'task-a');
    assert.equal(updatedTaskA?.status, 'running');
    assert.equal(updatedTaskA?.cloudBinding?.tabId, tabUuid);
    assert.equal(
      updatedTaskA?.cloudBinding?.sessionUrl,
      'https://gemini.google.com/app/session-123',
    );
    assert.equal(launched.detail.wave.status, 'active');
  });

  test('createWave rolls back orphaned wave when duplicate branch task fails', async () => {
    const repo = createMemoryRepo();
    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/repo/proj-1',
      resolveBaseCommit: async () => '1234567890abcdef1234567890abcdef12345678',
      runPreflight: async () => cleanPreflight,
    });

    await assert.rejects(
      () =>
        service.createWave({
          projectId: 'proj-1',
          title: 'Dup Branch Wave',
          parentBranch: 'test/m1',
          tasks: [
            {
              id: 't1',
              title: 'One',
              branchName: 'feat/same',
              executor: 'cloud-web',
              exclusivePaths: ['src/a.ts'],
              sharedAppendPaths: [],
              verificationCommands: [],
              promptText: 'A',
              dependsOnTaskIds: [],
            },
            {
              id: 't2',
              title: 'Two',
              branchName: 'feat/same',
              executor: 'cloud-web',
              exclusivePaths: ['src/b.ts'],
              sharedAppendPaths: [],
              verificationCommands: [],
              promptText: 'B',
              dependsOnTaskIds: [],
            },
          ],
        }),
      (err: unknown) => err instanceof AppError && err.code === 'BRANCH_TASK_DUPLICATE_BRANCH',
    );
    assert.deepEqual(service.listWaves('proj-1'), []);
  });

  test('upsertTask reconciles draft <-> conflict_blocked statuses when paths change or resolve', async () => {
    const repo = createMemoryRepo();
    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/repo/proj-1',
      resolveBaseCommit: async () => '1234567890abcdef1234567890abcdef12345678',
      runPreflight: async () => cleanPreflight,
    });

    const created = await service.createWave({
      projectId: 'proj-1',
      title: 'Reconcile Wave',
      parentBranch: 'test/m1',
      tasks: [
        {
          id: 't1',
          title: 'One',
          branchName: 'feat/one',
          executor: 'cloud-web',
          exclusivePaths: ['src/a.ts'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'A',
          dependsOnTaskIds: [],
        },
      ],
    });
    assert.equal(created.tasks[0]?.status, 'draft');

    // Adding overlapping task must mark both conflict_blocked
    const withConflict = service.upsertTask('proj-1', created.wave.id, {
      id: 't2',
      title: 'Two',
      branchName: 'feat/two',
      executor: 'cloud-web',
      exclusivePaths: ['src/a.ts'],
      sharedAppendPaths: [],
      verificationCommands: [],
      promptText: 'B',
      dependsOnTaskIds: [],
    });
    assert.equal(withConflict.conflicts.length, 1);
    assert.equal(withConflict.tasks.find((t) => t.id === 't1')?.status, 'conflict_blocked');
    assert.equal(withConflict.tasks.find((t) => t.id === 't2')?.status, 'conflict_blocked');

    // Narrowing t2 exclusivePaths resolves conflict and restores both to draft
    const resolved = service.upsertTask('proj-1', created.wave.id, {
      id: 't2',
      title: 'Two',
      branchName: 'feat/two',
      executor: 'cloud-web',
      exclusivePaths: ['src/b.ts'],
      sharedAppendPaths: [],
      verificationCommands: [],
      promptText: 'B',
      dependsOnTaskIds: [],
    });
    assert.equal(resolved.conflicts.length, 0);
    assert.equal(resolved.tasks.find((t) => t.id === 't1')?.status, 'draft');
    assert.equal(resolved.tasks.find((t) => t.id === 't2')?.status, 'draft');
  });

  test('createWave rejects option-like parentBranch and launchCloudTasks checks empty targets & unknown provider', async () => {
    const repo = createMemoryRepo();
    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/repo/proj-1',
      runPreflight: async () => cleanPreflight,
    });

    await assert.rejects(
      () =>
        service.createWave({
          projectId: 'proj-1',
          title: 'Bad Ref',
          parentBranch: '--verify',
          tasks: [],
        }),
      (err: unknown) => err instanceof AppError && err.code === 'GIT_INVALID_BRANCH',
    );

    const localOnlyService = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/repo/proj-1',
      resolveBaseCommit: async () => '1234567890abcdef1234567890abcdef12345678',
      runPreflight: async () => cleanPreflight,
    });
    const wave = await localOnlyService.createWave({
      projectId: 'proj-1',
      title: 'Local Only',
      parentBranch: 'main',
      tasks: [
        {
          id: 't-local',
          title: 'Local',
          branchName: 'feat/local',
          executor: 'local-worktree',
          exclusivePaths: ['src/l.ts'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'L',
          dependsOnTaskIds: [],
        },
      ],
    });

    await assert.rejects(
      () =>
        localOnlyService.launchCloudTasks('proj-1', wave.wave.id, {
          providerId: 'unknown-provider',
          sessionKind: 'task',
          mode: 'prefill',
          staggerMs: 0,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'CLOUD_SESSION_PROVIDER_NOT_FOUND',
    );

    await assert.rejects(
      () =>
        localOnlyService.launchCloudTasks('proj-1', wave.wave.id, {
          providerId: 'gemini-web',
          sessionKind: 'task',
          mode: 'prefill',
          staggerMs: 0,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'BRANCH_NO_CLOUD_TASKS',
    );
  });

  test('rejects invalid task branchName in createWave and upsertTask', async () => {
    const repo = createMemoryRepo();
    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/repo/proj-1',
      resolveBaseCommit: async () => '1234567890abcdef1234567890abcdef12345678',
      runPreflight: async () => cleanPreflight,
    });

    for (const badBranch of ['--upload-pack=evil', 'HEAD', 'feat..bar', 'feat/a.lock']) {
      await assert.rejects(
        () =>
          service.createWave({
            projectId: 'proj-1',
            title: 'Bad Branch Wave',
            parentBranch: 'test/m1',
            tasks: [
              {
                title: 'Bad',
                branchName: badBranch,
                executor: 'cloud-web',
                exclusivePaths: ['src/**'],
                sharedAppendPaths: [],
                verificationCommands: [],
                promptText: 'x',
                dependsOnTaskIds: [],
              },
            ],
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'GIT_INVALID_BRANCH' && err.status === 400,
      );
    }

    const wave = await service.createWave({
      projectId: 'proj-1',
      title: 'Valid Wave',
      parentBranch: 'test/m1',
      tasks: [],
    });

    assert.throws(
      () =>
        service.upsertTask('proj-1', wave.wave.id, {
          title: 'Bad Upsert',
          branchName: '--exec=evil',
          executor: 'cloud-web',
          exclusivePaths: ['src/**'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'x',
          dependsOnTaskIds: [],
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'GIT_INVALID_BRANCH' && err.status === 400,
    );
  });

  test('launchCloudTasks skips already running/prefilled/verified tasks when taskIds is omitted', async () => {
    const repo = createMemoryRepo();
    const launchedBranches: string[] = [];
    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/repo/proj-1',
      resolveBaseCommit: async () => '1234567890abcdef1234567890abcdef12345678',
      runPreflight: async () => cleanPreflight,
      launchCloudBatch: async (tasks) => {
        launchedBranches.push(...tasks.map((t) => t.branchName));
        return tasks.map((t) => ({
          branchName: t.branchName,
          providerId: t.provider.id,
          status: 'sent' as const,
          tabId: `tab-${t.branchName}`,
          sessionUrl: `https://gemini.google.com/app/${t.branchName}`,
          promptText: t.promptText,
          message: 'sent',
        }));
      },
    });

    const created = await service.createWave({
      projectId: 'proj-1',
      title: 'Incremental Launch Wave',
      parentBranch: 'test/m1',
      tasks: [
        {
          id: 'task-running',
          title: 'Already Running',
          branchName: 'feat/running',
          executor: 'cloud-web',
          exclusivePaths: ['src/a/**'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'A',
          dependsOnTaskIds: [],
          cloudBinding: {
            providerId: 'gemini-web',
            entryUrl: 'https://gemini.google.com/app',
            sessionKind: 'task',
            launchMode: 'auto-send',
            repoConnected: true,
            tabId: 'tab-original',
            sessionUrl: 'https://gemini.google.com/app/original',
            turnCount: 2,
            maxTurns: 3,
          },
        },
        {
          id: 'task-draft',
          title: 'Still Draft',
          branchName: 'feat/draft',
          executor: 'cloud-web',
          exclusivePaths: ['src/b/**'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'B',
          dependsOnTaskIds: [],
        },
      ],
    });

    service.updateTaskStatus('proj-1', created.wave.id, 'task-running', 'running');

    const draft = created.tasks.find((t) => t.id === 'task-draft');
    assert.ok(draft);
    for (const [limit, updatedAt] of [
      [1, draft.updatedAt],
      [2, 'stale'],
    ] as const) {
      await assert.rejects(
        service.launchCloudTasks('proj-1', created.wave.id, {
          providerId: 'gemini-web',
          sessionKind: 'task',
          mode: 'auto-send',
          staggerMs: 0,
          taskIds: [draft.id],
          queue: { limit, versions: [{ id: draft.id, updatedAt }] },
        }),
        (err: unknown) => err instanceof AppError && err.code === 'BRANCH_LAUNCH_STATE_CHANGED',
      );
    }
    assert.deepEqual(launchedBranches, []);
    const res = await service.launchCloudTasks('proj-1', created.wave.id, {
      providerId: 'gemini-web',
      sessionKind: 'task',
      mode: 'auto-send',
      staggerMs: 0,
    });

    assert.deepEqual(launchedBranches, ['feat/draft']);
    const runningTask = res.detail.tasks.find((t) => t.id === 'task-running');
    assert.equal(runningTask?.cloudBinding?.tabId, 'tab-original');
    assert.equal(runningTask?.cloudBinding?.turnCount, 2);
  });

  test('preflightWave and updateTaskStatus cover 404 and conflict reconciliation', async () => {
    const repo = createMemoryRepo();
    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/repo/proj-1',
      resolveBaseCommit: async () => '1234567890abcdef1234567890abcdef12345678',
      runPreflight: async () => cleanPreflight,
    });

    const created = await service.createWave({
      projectId: 'proj-1',
      title: 'Reconcile Wave',
      parentBranch: 'test/m1',
      tasks: [
        {
          id: 'task-c1',
          title: 'C1',
          branchName: 'feat/c1',
          executor: 'cloud-web',
          exclusivePaths: ['src/shared/**'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: '1',
          dependsOnTaskIds: [],
        },
        {
          id: 'task-c2',
          title: 'C2',
          branchName: 'feat/c2',
          executor: 'cloud-web',
          exclusivePaths: ['src/shared/index.ts'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: '2',
          dependsOnTaskIds: [],
        },
      ],
    });

    const pf = await service.preflightWave('proj-1', created.wave.id);
    assert.equal(pf.ok, true);

    assert.throws(
      () => service.updateTaskStatus('proj-1', created.wave.id, 'missing-task', 'closed'),
      (err: unknown) =>
        err instanceof AppError && err.code === 'BRANCH_TASK_NOT_FOUND' && err.status === 404,
    );

    const reconciled = service.updateTaskStatus('proj-1', created.wave.id, 'task-c2', 'closed');
    assert.equal(reconciled.conflicts.length, 0);
    assert.equal(reconciled.tasks.find((t) => t.id === 'task-c1')?.status, 'draft');
  });
});

describe('createBranchOrchestrationRoutes HTTP integration', () => {
  test('supports wave CRUD, preflight, task status update, and cloud launch via HTTP', async () => {
    const repo = createMemoryRepo();
    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: (id) => (id === 'proj-1' ? '/repo/proj-1' : null),
      resolveBaseCommit: async () => 'abcdef1234567890abcdef1234567890abcdef12',
      runPreflight: async () => cleanPreflight,
      launchCloudBatch: async (items) =>
        items.map((item) => ({
          branchName: item.branchName,
          providerId: 'gemini-web',
          status: 'prefilled' as const,
          tabId: '22222222-2222-4222-8222-222222222222',
          promptText: item.promptText,
          message: '已预填就绪。',
        })),
    });
    const handler = createBranchOrchestrationRoutes(service);

    const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const parts = url.pathname.split('/').filter(Boolean);
      try {
        const handled = handler({
          req,
          res,
          method: req.method ?? 'GET',
          parts,
          url,
        });
        if (!handled) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Not found' }));
          return;
        }
        await handled;
      } catch (error) {
        const status = error instanceof AppError ? error.status : 400;
        const code = error instanceof AppError ? error.code : 'BAD_REQUEST';
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            error: { code, message: error instanceof Error ? error.message : String(error) },
          }),
        );
      }
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      const createRes = await fetch(`${base}/api/branch-orchestration/waves`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: 'proj-1',
          title: 'HTTP Wave',
          parentBranch: 'test/m1',
          tasks: [
            {
              id: 'task-http-1',
              title: 'Cloud Task',
              branchName: 'feat/http-1',
              executor: 'cloud-web',
              exclusivePaths: ['server/modules/a/**'],
              sharedAppendPaths: [],
              verificationCommands: ['npm test'],
              promptText: 'Implement HTTP task',
              dependsOnTaskIds: [],
            },
          ],
        }),
      });
      assert.equal(createRes.status, 200);
      const created = (await createRes.json()) as {
        wave: OrchestrationWave;
        tasks: BranchTaskCard[];
      };
      assert.equal(created.wave.title, 'HTTP Wave');

      const listRes = await fetch(`${base}/api/branch-orchestration/waves?projectId=proj-1`);
      assert.equal(listRes.status, 200);
      const listed = (await listRes.json()) as { waves: OrchestrationWave[] };
      assert.equal(listed.waves.length, 1);

      const preflightRes = await fetch(
        `${base}/api/branch-orchestration/waves/${created.wave.id}/preflight?projectId=proj-1`,
        { method: 'POST' },
      );
      assert.equal(preflightRes.status, 200);
      const preflightBody = (await preflightRes.json()) as GitPreflightResult;
      assert.equal(preflightBody.ok, true);

      const launchRes = await fetch(
        `${base}/api/branch-orchestration/waves/${created.wave.id}/launch-cloud?projectId=proj-1`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'prefill', staggerMs: 0 }),
        },
      );
      assert.equal(launchRes.status, 200);
      const launchBody = (await launchRes.json()) as {
        results: Array<{ status: string }>;
        detail: { tasks: BranchTaskCard[] };
      };
      assert.equal(launchBody.results[0]?.status, 'prefilled');
      assert.equal(launchBody.detail.tasks[0]?.status, 'prefilled');

      const delRes = await fetch(
        `${base}/api/branch-orchestration/waves/${created.wave.id}?projectId=proj-1`,
        { method: 'DELETE' },
      );
      assert.equal(delRes.status, 200);
    } finally {
      server.close();
    }
  });
});

test('Gemini wave prefill replaces only restored sibling drafts and verifies each tab', async () => {
  const pages = new Map<string, { draft: string; task: boolean }>();
  const modelClicks: string[] = [];
  let restoreOverride: string | undefined;
  let failModel = false;
  const writes: string[] = [];
  const repo = createMemoryRepo();
  const service = createBranchOrchestrationService({
    repo,
    resolveProjectRoot: () => '/test',
    resolveBaseCommit: async () => 'a'.repeat(40),
    runPreflight: async () => cleanPreflight,
    createDriver: () => ({
      async invoke(call) {
        const url = 'https://gemini.google.com/app';
        if (call.name === 'browser_open_tab') {
          const tabId = randomUUID();
          const draft =
            pages.size === 4
              ? 'T01\n人工改写'
              : (restoreOverride ?? pages.values().next().value?.draft ?? '');
          pages.set(tabId, { draft, task: false });
          return { text: `tabId: ${tabId}\n已打开 ${url}` };
        }
        const page = pages.get(call.tabId ?? '');
        assert.ok(page);
        if (call.name === 'browser_snapshot')
          return {
            text: JSON.stringify({
              url,
              mode: page.task ? 'task' : 'chat',
              inputReady: true,
              inputText: page.draft,
              neonSelected: !failModel && (pages.size > 1 || modelClicks.length === 2),
              modelRef: failModel || modelClicks.length === 0 ? 'r1-3' : undefined,
              neonRef: modelClicks.length === 1 ? 'r1-4' : undefined,
              blocked: 'none',
              generating: false,
              userCount: 0,
              replyCount: 0,
              lastUserText: '',
              lastReplyText: '',
              taskRef: page.task ? undefined : 'r1-1',
              inputRef: page.task ? 'r1-2' : undefined,
            }),
          };
        if (call.name === 'browser_click') {
          if (page.task) {
            assert.ok(page.draft);
            if (failModel) {
              failModel = false;
              restoreOverride = page.draft;
              throw new Error('model switch unavailable');
            }
            modelClicks.push(String(call.args.target));
            return {};
          }
          assert.equal(call.args.target, 'r1-1');
          page.task = true;
          return {};
        }
        assert.equal(call.name, 'browser_type');
        assert.equal(call.args.submit, false);
        assert.equal(call.args.clear, false);
        assert.equal(call.args.geminiReplaceDraft ?? '', page.draft);
        writes.push(String(call.args.text));
        page.draft = pages.size === 6 ? 'wrong' : String(call.args.text);
        return {};
      },
    }),
  });
  const prompts = Array.from({ length: 6 }, (_, i) => `T0${i + 1}\n独立任务`);
  const { wave } = await service.createWave({
    projectId: 'p',
    title: 'Wave 1',
    parentBranch: 'main',
    tasks: prompts.map((promptText, i) => ({
      id: 'task-' + i,
      title: 'Task ' + i,
      branchName: 'feat/task-' + i,
      promptText,
      executor: 'cloud-web',
      exclusivePaths: [],
      sharedAppendPaths: [],
      verificationCommands: [],
      dependsOnTaskIds: [],
    })),
  });
  const { results } = await service.launchCloudTasks('p', wave.id, {
    mode: 'prefill',
    providerId: 'gemini-web',
    sessionKind: 'task',
    staggerMs: 0,
  });
  assert.deepEqual(
    results.map((r) => r.status),
    [...Array(4).fill('prefilled'), 'fallback_clipboard', 'fallback_clipboard'],
  );
  assert.deepEqual(
    [...pages.values()].map((p) => p.draft),
    [...prompts.slice(0, 4), 'T01\n人工改写', 'wrong'],
  );
  assert.deepEqual(writes, [...prompts.slice(0, 4), prompts[5]]);
  const failed = repo.getTask(wave.id, 'task-4');
  assert.ok(failed?.cloudBinding?.tabId);
  const retryPrefill = { tabId: failed.cloudBinding.tabId, updatedAt: failed.updatedAt };
  const single = {
    mode: 'prefill',
    sessionKind: 'task',
    providerId: 'gemini-web',
    taskIds: ['task-4'],
    staggerMs: 0,
    retryPrefill,
  } as const;
  const retryOne = (patch: Partial<Parameters<typeof service.launchCloudTasks>[2]> = {}) =>
    service.launchCloudTasks('p', wave.id, { ...single, taskIds: ['task-4'], ...patch });
  await assert.rejects(retryOne({ mode: 'auto-send' }), { code: 'BRANCH_LAUNCH_STATE_CHANGED' });
  await assert.rejects(retryOne({ retryPrefill: { ...retryPrefill, tabId: randomUUID() } }), {
    code: 'BRANCH_LAUNCH_STATE_CHANGED',
  });
  await assert.rejects(retryOne({ retryPrefill: { ...retryPrefill, updatedAt: 'old' } }), {
    code: 'BRANCH_LAUNCH_STATE_CHANGED',
  });
  await assert.rejects(retryOne({ taskIds: ['task-4', 'task-5'] }), {
    code: 'BRANCH_LAUNCH_STATE_CHANGED',
  });
  assert.equal((await retryOne()).results[0]?.status, 'fallback_clipboard');
  assert.equal(pages.size, 6);
  assert.equal(pages.get(retryPrefill.tabId)?.draft, 'T01\n人工改写');
  const tab = pages.get(retryPrefill.tabId);
  const updated = repo.getTask(wave.id, 'task-4');
  assert.ok(tab && updated && prompts[4]);
  tab.draft = prompts[4];
  const sameTab = await retryOne({
    retryPrefill: { ...retryPrefill, updatedAt: updated.updatedAt },
  });
  assert.equal(sameTab.results[0]?.status, 'prefilled');
  assert.equal(sameTab.results[0]?.tabId, retryPrefill.tabId);
  assert.equal(pages.size, 6);
  assert.equal(writes.length, 5);
  await assert.rejects(retryOne(), { code: 'BRANCH_LAUNCH_STATE_CHANGED' });
  const retry = () =>
    service.launchCloudTasks('p', wave.id, {
      mode: 'prefill',
      providerId: 'gemini-web',
      sessionKind: 'task',
      staggerMs: 0,
      taskIds: ['task-4'],
    });
  assert.equal((await retry()).results[0]?.status, 'prefilled');
  const first = repo.getTask(wave.id, 'task-0');
  assert.ok(first);
  repo.upsertTask({ ...first, promptText: 'changed' });
  // A manually restored text can match edited metadata without matching the original tab.
  restoreOverride = 'changed';
  assert.equal((await retry()).results[0]?.status, 'fallback_clipboard');
  assert.equal(writes.length, 6);
  assert.deepEqual(modelClicks, ['r1-3', 'r1-4']);

  // The final two tabs share the same restored draft even when the model step fails.
  const second = repo.getTask(wave.id, 'task-1');
  assert.ok(second);
  repo.upsertTask({ ...second, status: 'fallback_clipboard' });
  failModel = true;
  restoreOverride = '';
  const repeated = await service.launchCloudTasks('p', wave.id, {
    mode: 'prefill',
    providerId: 'gemini-web',
    sessionKind: 'task',
    staggerMs: 0,
    taskIds: ['task-1', 'task-2'],
  });
  assert.deepEqual(
    repeated.results.map((r) => r.status),
    ['fallback_clipboard', 'prefilled'],
  );
  assert.equal([...pages.values()].at(-1)?.draft, prompts[2]);
  const source = repo.getTask(wave.id, 'task-2');
  assert.ok(source?.cloudBinding?.tabId);
  const restoreTabId = source.cloudBinding.tabId;
  pages.delete(restoreTabId);
  restoreOverride = source.promptText;
  const restore = (mode: 'prefill' | 'auto-send', oldId: string) =>
    service.launchCloudTasks('p', wave.id, {
      mode,
      sessionKind: 'task',
      providerId: 'gemini-web',
      staggerMs: 0,
      taskIds: [source.id],
      queue: {
        limit: 8,
        versions: [{ id: source.id, updatedAt: source.updatedAt, restoreTabId: oldId }],
      },
    });
  const count = pages.size;
  await assert.rejects(restore('auto-send', restoreTabId), { code: 'BRANCH_LAUNCH_STATE_CHANGED' });
  await assert.rejects(restore('prefill', randomUUID()), { code: 'BRANCH_LAUNCH_STATE_CHANGED' });
  assert.equal(pages.size, count);
  const rebound = await restore('prefill', restoreTabId);
  assert.equal(rebound.results[0]?.status, 'prefilled');
  assert.notEqual(rebound.results[0]?.tabId, restoreTabId);
  assert.equal((await retry()).results[0]?.status, 'prefilled');
  assert.equal([...pages.values()].at(-1)?.draft, prompts[4]);

  // On the next restart Gemini restores the last draft, ahead of its queue position.
  const versions = ['task-2', 'task-4'].map((id) => {
    const row = repo.getTask(wave.id, id);
    assert.ok(row?.cloudBinding?.tabId);
    pages.delete(row.cloudBinding.tabId);
    return { id, updatedAt: row.updatedAt, restoreTabId: row.cloudBinding.tabId };
  });
  restoreOverride = prompts[4];
  const restored = await service.launchCloudTasks('p', wave.id, {
    mode: 'prefill',
    sessionKind: 'task',
    providerId: 'gemini-web',
    staggerMs: 0,
    taskIds: versions.map((v) => v.id),
    queue: { limit: 8, versions },
  });
  assert.deepEqual(
    restored.results.map((item) => item.promptText),
    [prompts[4], prompts[2]],
  );
  for (const item of restored.results) {
    assert.equal(item.status, 'prefilled');
    assert.ok(item.tabId);
    const row = restored.detail.tasks.find((t) => t.branchName === item.branchName);
    assert.equal(row?.cloudBinding?.tabId, item.tabId);
    assert.equal(pages.get(item.tabId)?.draft, row?.promptText);
  }
});
