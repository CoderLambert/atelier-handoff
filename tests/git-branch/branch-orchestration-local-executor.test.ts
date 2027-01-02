/**
 * @file 验证 M6 并行分支编排本地 worktree 执行器、批量启动协调器与 HTTP 路由。
 * @implementation 使用真实临时 Git 仓库与隔离 worktreeRoot 验证工作树创建、二次复用、exclusivePaths 冲突拦截、inFlightLaunch 并发防重入、非法分支名/重叠目录拦截与 POST /launch-local 接口。
 * @updated 2027-01-02T12:15:00+08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, test } from 'node:test';
import { AppError } from '#shared/errors.js';
import type { BranchTaskCard, OrchestrationWave } from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import {
  createBranchOrchestrationService,
  createLocalWorktreeExecutor,
  type LocalWorktreeExecutor,
} from '#server/modules/branch-orchestration/index.js';
import { createBranchOrchestrationRoutes } from '#server/http/branch-orchestration/routes.js';

function createTempGitRepo(): {
  repoDir: string;
  worktreeRoot: string;
  baseCommit: string;
  cleanup: () => void;
} {
  const root = mkdtempSync(join(tmpdir(), 'atelier-m6-local-'));
  const repoDir = join(root, 'repo');
  const worktreeRoot = join(root, 'worktrees');
  mkdirSync(repoDir, { recursive: true });
  mkdirSync(worktreeRoot, { recursive: true });

  const git = (args: string[]) =>
    execFileSync('git', args, {
      cwd: repoDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    }).trim();

  git(['init', '-b', 'main']);
  writeFileSync(join(repoDir, 'README.md'), '# demo\n', 'utf8');
  git(['add', 'README.md']);
  git(['commit', '-m', 'init']);
  const baseCommit = git(['rev-parse', 'HEAD']);

  return {
    repoDir,
    worktreeRoot,
    baseCommit,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function createInMemoryRepo(): Omit<BranchOrchestrationRepository, 'listActiveWaves'> {
  const waves = new Map<string, OrchestrationWave>();
  const tasks = new Map<string, BranchTaskCard>();
  let nextEventId = 1;

  return {
    createWave(wave) {
      waves.set(wave.id, wave);
      return wave;
    },
    createWaveWithTasks(wave, initialTasks) {
      waves.set(wave.id, wave);
      for (const task of initialTasks) tasks.set(task.id, task);
      return { wave, tasks: [...initialTasks] };
    },
    getWave(projectId, waveId) {
      const wave = waves.get(waveId);
      return wave && wave.projectId === projectId ? wave : undefined;
    },
    listWavesByProject(projectId) {
      return Array.from(waves.values()).filter((w) => w.projectId === projectId);
    },
    updateWaveBaseCommit(projectId, waveId, baseCommit, updatedAt) {
      const wave = waves.get(waveId);
      if (!wave || wave.projectId !== projectId) return false;
      waves.set(waveId, { ...wave, baseCommit, updatedAt });
      return true;
    },
    updateWaveStatus(projectId, waveId, status, updatedAt, checkpointCommit) {
      const wave = waves.get(waveId);
      if (!wave || wave.projectId !== projectId) return false;
      waves.set(waveId, {
        ...wave,
        status,
        checkpointCommit: checkpointCommit !== undefined ? checkpointCommit : wave.checkpointCommit,
        updatedAt,
      });
      return true;
    },
    updateWaveCoordinatorSession(waveId, coordinatorSessionId, updatedAt) {
      const wave = waves.get(waveId);
      if (!wave) return false;
      waves.set(waveId, { ...wave, coordinatorSessionId, updatedAt });
      return true;
    },
    deleteWave(projectId, waveId) {
      const wave = waves.get(waveId);
      if (!wave || wave.projectId !== projectId) return false;
      waves.delete(waveId);
      for (const [id, task] of tasks.entries()) {
        if (task.waveId === waveId) tasks.delete(id);
      }
      return true;
    },
    upsertTask(task) {
      tasks.set(task.id, task);
      return task;
    },
    updateTaskStatus(waveId, taskId, status, updatedAt) {
      const task = tasks.get(taskId);
      if (!task || task.waveId !== waveId) return false;
      tasks.set(taskId, { ...task, status, updatedAt });
      return true;
    },
    bindTaskTicket(waveId, taskId, ticketId, updatedAt) {
      const task = tasks.get(taskId);
      if (!task || task.waveId !== waveId) return false;
      tasks.set(taskId, { ...task, ticketId, updatedAt });
      return true;
    },
    getTask(waveId, taskId) {
      const task = tasks.get(taskId);
      return task && task.waveId === waveId ? task : undefined;
    },
    listTasksByWave(waveId) {
      return Array.from(tasks.values()).filter((t) => t.waveId === waveId);
    },
    deleteTask(waveId, taskId) {
      const task = tasks.get(taskId);
      if (!task || task.waveId !== waveId) return false;
      tasks.delete(taskId);
      return true;
    },
    appendEvent(input) {
      return {
        id: nextEventId++,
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
        payload: input.payload ?? null,
        createdAt: input.createdAt,
      };
    },
    listEventsByWave() {
      return { events: [], hasMore: false, nextBeforeId: null };
    },
  };
}

describe('local-worktree-executor', () => {
  test('provisions and reuses an isolated git worktree under managed worktreeRoot', async () => {
    const env = createTempGitRepo();
    try {
      const executor = createLocalWorktreeExecutor();
      const first = await executor.provisionWorktree({
        repoPath: env.repoDir,
        worktreeRoot: env.worktreeRoot,
        waveId: 'wave-1',
        taskId: 'task-a',
        branchName: 'feat/task-a',
        baseRef: env.baseCommit,
        createBranchIfMissing: true,
        linkNodeModules: false,
      });

      assert.equal(first.status, 'launched');
      assert.equal(first.baseCommit, env.baseCommit);
      assert.equal(existsSync(join(first.worktreePath, 'README.md')), true);
      assert.equal(first.worktreePath.startsWith(env.worktreeRoot), true);

      const second = await executor.provisionWorktree({
        repoPath: env.repoDir,
        worktreeRoot: env.worktreeRoot,
        waveId: 'wave-1',
        taskId: 'task-a',
        branchName: 'feat/task-a',
        baseRef: env.baseCommit,
        createBranchIfMissing: true,
        linkNodeModules: false,
      });

      assert.equal(second.status, 'reused');
      assert.equal(second.worktreeId, first.worktreeId);
      assert.equal(second.worktreePath, first.worktreePath);

      await executor.removeWorktree({
        repoPath: env.repoDir,
        worktreeRoot: env.worktreeRoot,
        worktreePath: first.worktreePath,
      });
      assert.equal(existsSync(first.worktreePath), false);
    } finally {
      env.cleanup();
    }
  });

  test('rejects invalid branch names and overlapping worktreeRoot', async () => {
    const env = createTempGitRepo();
    try {
      const executor = createLocalWorktreeExecutor();
      await assert.rejects(
        () =>
          executor.provisionWorktree({
            repoPath: env.repoDir,
            worktreeRoot: env.worktreeRoot,
            waveId: 'wave-1',
            taskId: 'task-bad',
            branchName: '--evil-flag',
            baseRef: env.baseCommit,
            createBranchIfMissing: true,
            linkNodeModules: false,
          }),
        (err: unknown) => err instanceof AppError && err.code === 'GIT_INVALID_BRANCH',
      );

      await assert.rejects(
        () =>
          executor.provisionWorktree({
            repoPath: env.repoDir,
            worktreeRoot: join(env.repoDir, 'nested-wt'),
            waveId: 'wave-1',
            taskId: 'task-overlap',
            branchName: 'feat/overlap',
            baseRef: env.baseCommit,
            createBranchIfMissing: true,
            linkNodeModules: false,
          }),
        (err: unknown) => err instanceof AppError && err.code === 'GIT_DIRECTORY_OVERLAP',
      );
    } finally {
      env.cleanup();
    }
  });

  test('launchLocalTasks enforces exclusivePaths conflict gate, inFlightLaunch mutex, and HTTP route', async () => {
    const env = createTempGitRepo();
    try {
      const repo = createInMemoryRepo();
      const mutations: string[] = [];
      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: (id) => (id === 'proj-1' ? env.repoDir : null),
        resolveWorktreeRoot: () => env.worktreeRoot,
        hooks: {
          onMutation: (_projectId, _waveId, reason) => mutations.push(reason),
        },
      });

      const created = await service.createWave({
        projectId: 'proj-1',
        title: 'Local Wave',
        parentBranch: 'main',
        tasks: [
          {
            id: 't1',
            title: 'Feature A',
            branchName: 'feat/local-a',
            executor: 'local-worktree',
            exclusivePaths: ['src/a/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'implement A',
            dependsOnTaskIds: [],
          },
          {
            id: 't2',
            title: 'Feature B',
            branchName: 'feat/local-b',
            executor: 'local-worktree',
            exclusivePaths: ['src/b/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'implement B',
            dependsOnTaskIds: [],
          },
        ],
      });

      // Dispatch via HTTP route POST /api/branch-orchestration/waves/:waveId/launch-local
      const route = createBranchOrchestrationRoutes(service);
      const req = Object.assign(Readable.from([JSON.stringify({ taskIds: ['t1'] })]), {
        headers: { 'content-type': 'application/json' },
      }) as unknown as IncomingMessage;
      let statusCode = 200;
      let responseBody = '';
      const res = {
        statusCode: 200,
        setHeader() {},
        writeHead(code: number) {
          statusCode = code;
        },
        end(chunk?: string) {
          responseBody = chunk ?? '';
        },
        on() {},
        once() {},
        off() {},
      } as unknown as ServerResponse;

      const url = new URL(
        `http://localhost/api/branch-orchestration/waves/${created.wave.id}/launch-local?projectId=proj-1`,
      );
      await route({
        req,
        res,
        method: 'POST',
        parts: ['api', 'branch-orchestration', 'waves', created.wave.id, 'launch-local'],
        url,
      });

      assert.equal(statusCode, 200);
      const parsed = JSON.parse(responseBody) as {
        results: Array<{ taskId: string; status: string; worktreePath?: string }>;
        detail: { wave: { status: string }; tasks: BranchTaskCard[] };
      };
      assert.equal(parsed.results.length, 1);
      assert.equal(parsed.results[0]?.taskId, 't1');
      assert.equal(parsed.results[0]?.status, 'launched');
      assert.equal(parsed.detail.wave.status, 'active');
      const task1 = parsed.detail.tasks.find((t) => t.id === 't1');
      assert.equal(task1?.status, 'running');
      assert.ok(task1?.localBinding?.worktreePath);
      assert.ok(mutations.includes('local_tasks_launched'));

      // Add a conflicting task overlapping src/b/** -> launchLocalTasks must throw 409 BRANCH_PATH_CONFLICT
      service.upsertTask('proj-1', created.wave.id, {
        id: 't3',
        title: 'Conflicting B',
        branchName: 'feat/local-b-conflict',
        executor: 'local-worktree',
        exclusivePaths: ['src/b/sub.ts'],
        sharedAppendPaths: [],
        verificationCommands: [],
        promptText: 'conflict',
        dependsOnTaskIds: [],
      });

      await assert.rejects(
        () =>
          service.launchLocalTasks('proj-1', created.wave.id, {
            taskIds: ['t2'],
            createBranchIfMissing: true,
            linkNodeModules: false,
          }),
        (err: unknown) => err instanceof AppError && err.code === 'BRANCH_PATH_CONFLICT',
      );
    } finally {
      env.cleanup();
    }
  });

  test('rejects concurrent duplicate launchLocalTasks calls via inFlightLaunch mutex', async () => {
    const env = createTempGitRepo();
    try {
      const repo = createInMemoryRepo();
      let releaseGate: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      const slowExecutor: LocalWorktreeExecutor = {
        async provisionWorktree(input) {
          await gate;
          return {
            status: 'launched',
            worktreeId: `wt-${input.taskId}`,
            worktreePath: join(input.worktreeRoot, input.taskId),
            baseCommit: env.baseCommit,
          };
        },
        async removeWorktree() {},
      };

      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => env.repoDir,
        resolveWorktreeRoot: () => env.worktreeRoot,
        localWorktreeExecutor: slowExecutor,
      });

      const created = await service.createWave({
        projectId: 'proj-1',
        title: 'Concurrent Wave',
        parentBranch: 'main',
        tasks: [
          {
            id: 't1',
            title: 'Slow task',
            branchName: 'feat/slow',
            executor: 'local-worktree',
            exclusivePaths: ['src/slow/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'slow',
            dependsOnTaskIds: [],
          },
        ],
      });

      const firstCall = service.launchLocalTasks('proj-1', created.wave.id, {
        createBranchIfMissing: true,
        linkNodeModules: false,
      });
      await assert.rejects(
        () =>
          service.launchLocalTasks('proj-1', created.wave.id, {
            createBranchIfMissing: true,
            linkNodeModules: false,
          }),
        (err: unknown) => err instanceof AppError && err.code === 'BRANCH_LAUNCH_IN_FLIGHT',
      );
      releaseGate();
      const res = await firstCall;
      assert.equal(res.results[0]?.status, 'launched');
    } finally {
      env.cleanup();
    }
  });
});
