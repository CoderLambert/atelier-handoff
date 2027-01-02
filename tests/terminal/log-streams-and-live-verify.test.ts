/**
 * @file 验证通用实时任务日志流引擎（LogStreamService）、HTTP 路由及分支后台异步流式验收全链路。
 * @implementation 覆盖多步骤偏移范围、UTF-16 代理对安全切片、落盘冷加载、中途取消恢复 ready_for_verify 状态，以及重验立即切换新 streamId 覆盖陈旧报错快照。
 * @updated 2027-01-02T12:15:00+08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';
import type {
  BranchTaskCard,
  BranchTaskStatus,
  OrchestrationWave,
  OrchestrationWaveStatus,
} from '#shared/branch-orchestration/index.js';
import type { LogStreamUpdatedEvent } from '#shared/log-streams/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { createLogStreamRoutes } from '#server/http/log-streams/routes.js';
import { createBranchOrchestrationRoutes } from '#server/http/branch-orchestration/routes.js';
import { createBranchOrchestrationService } from '#server/modules/branch-orchestration/service.js';
import { createLogStreamService, sliceUtf16Safe } from '#server/modules/log-streams/index.js';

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

function createMemoryRepo(): BranchOrchestrationRepository {
  const waves = new Map<string, OrchestrationWave>();
  const tasks = new Map<string, BranchTaskCard>();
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
      return [...waves.values()].filter((w) => w.projectId === projectId);
    },
    listActiveWaves() {
      return [...waves.values()].filter((w) => w.status !== 'merged' && w.status !== 'archived');
    },
    updateWaveBaseCommit(projectId, waveId, baseCommit, updatedAt) {
      const wave = waves.get(waveId);
      if (!wave || wave.projectId !== projectId) return false;
      waves.set(waveId, { ...wave, baseCommit, updatedAt });
      return true;
    },
    updateWaveStatus(projectId, waveId, status: OrchestrationWaveStatus, updatedAt, checkpoint) {
      const existing = waves.get(waveId);
      if (!existing || existing.projectId !== projectId) return false;
      const next: OrchestrationWave = {
        ...existing,
        status,
        ...(checkpoint !== undefined ? { checkpointCommit: checkpoint } : {}),
        updatedAt,
      };
      waves.set(waveId, next);
      return true;
    },
    deleteWave(projectId, waveId) {
      const existing = waves.get(waveId);
      if (!existing || existing.projectId !== projectId) return false;
      waves.delete(waveId);
      for (const [id, task] of tasks) {
        if (task.waveId === waveId) tasks.delete(id);
      }
      return true;
    },
    getTask(waveId, taskId) {
      const task = tasks.get(taskId);
      return task && task.waveId === waveId ? task : undefined;
    },
    listTasksByWave(waveId) {
      return [...tasks.values()].filter((t) => t.waveId === waveId);
    },
    upsertTask(task) {
      tasks.set(task.id, task);
      return task;
    },
    updateTaskStatus(waveId, taskId, status: BranchTaskStatus, updatedAt) {
      const existing = tasks.get(taskId);
      if (!existing || existing.waveId !== waveId) return false;
      const next: BranchTaskCard = { ...existing, status, updatedAt };
      tasks.set(taskId, next);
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
      const existing = tasks.get(taskId);
      if (!existing || existing.waveId !== waveId) return false;
      return tasks.delete(taskId);
    },
    bindTaskTicket(waveId, taskId, ticketId, updatedAt) {
      const existing = tasks.get(taskId);
      if (!existing || existing.waveId !== waveId) return false;
      tasks.set(taskId, { ...existing, ticketId, updatedAt });
      return true;
    },
  };
}

describe('LogStreamService core engine', () => {
  test('tracks multi-step offsets, UTF-16 surrogate boundaries, disk reload, and cancellation', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-logstream-'));
    try {
      // Surrogate pair '🚀' occupies 2 UTF-16 code units (index 1..2 in 'a🚀b').
      const sliced = sliceUtf16Safe('a🚀b', 0, 2);
      assert.equal(sliced.text, 'a');
      assert.equal(sliced.endOffset, 1);
      const rest = sliceUtf16Safe('a🚀b', sliced.endOffset, 10);
      assert.equal(rest.text, '🚀b');

      const updates: LogStreamUpdatedEvent[] = [];
      const service = createLogStreamService({
        storageDir: dir,
        flushIntervalMs: 0,
        maxRetainedStreams: 1,
        onUpdate: (ev) => updates.push(ev),
      });

      const writer = service.create({
        projectId: 'proj-1',
        scopeKind: 'unit-test',
        scopeId: 'job-1',
        title: 'Run verification suite',
        steps: [
          { label: 'Step A', command: 'echo a' },
          { label: 'Step B', command: 'echo b' },
        ],
      });

      writer.startStep(0);
      writer.appendLine('alpha-output');
      writer.finishStep(0, { status: 'succeeded', exitCode: 0, durationMs: 12 });

      writer.startStep(1);
      writer.appendLine('beta-output 🚀');
      writer.finishStep(1, { status: 'succeeded', exitCode: 0, durationMs: 25 });
      const completed = writer.complete('succeeded');

      assert.equal(completed.status, 'succeeded');
      assert.equal(completed.steps[0]?.startOffset, 0);
      assert.equal(completed.steps[0]?.endOffset, 'alpha-output\n'.length);
      assert.equal(completed.steps[1]?.startOffset, 'alpha-output\n'.length);
      assert.ok(updates.length >= 4);

      const page1 = service.readOutput(writer.streamId, 0, 6);
      assert.ok(page1);
      assert.equal(page1.text, 'alpha-');
      assert.equal(page1.nextOffset, 6);
      assert.equal(page1.eof, false);

      const page2 = service.readOutput(writer.streamId, page1.nextOffset ?? 0, 1_000);
      assert.ok(page2);
      assert.equal(page2.text, 'output\nbeta-output 🚀\n');
      assert.equal(page2.eof, true);

      // Force eviction of writer 1 by creating and cancelling writer 2, then reload writer 1 from disk.
      const writer2 = service.create({
        projectId: 'proj-1',
        scopeKind: 'unit-test',
        scopeId: 'job-2',
        title: 'Cancellable job',
        steps: [{ label: 'Long step' }, { label: 'Pending step' }],
      });
      writer2.startStep(0);
      writer2.appendLine('working...');
      let aborted = false;
      writer2.signal.addEventListener('abort', () => {
        aborted = true;
      });
      const cancelled = service.cancel(writer2.streamId);
      assert.equal(cancelled?.cancelled, true);
      assert.equal(aborted, true);
      assert.equal(cancelled?.meta.status, 'cancelled');
      assert.equal(cancelled?.meta.steps[0]?.status, 'cancelled');
      assert.equal(cancelled?.meta.steps[1]?.status, 'cancelled');

      await service.close();

      // Cold service instance reads persisted stream 1 from disk.
      const coldService = createLogStreamService({ storageDir: dir });
      const diskMeta = coldService.getMeta(writer.streamId);
      assert.equal(diskMeta?.status, 'succeeded');
      const diskOutput = coldService.readOutput(writer.streamId, 0, 1_000);
      assert.equal(diskOutput?.text, 'alpha-output\nbeta-output 🚀\n');
      await coldService.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Async streaming branch verification & HTTP log-stream endpoints', () => {
  test('startVerifyTask returns streamId immediately, streams live logs over HTTP, supports cancel, and replaces stale failure on rerun', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atelier-live-verify-'));
    const remoteDir = join(root, 'origin.git');
    const repoDir = join(root, 'repo');
    const worktreeRoot = join(root, 'worktrees');
    const logDir = join(root, 'logs');
    mkdirSync(remoteDir, { recursive: true });
    mkdirSync(repoDir, { recursive: true });
    mkdirSync(worktreeRoot, { recursive: true });

    try {
      await git(remoteDir, ['init', '--bare']);
      await git(repoDir, ['init', '-b', 'main']);
      await git(repoDir, ['remote', 'add', 'origin', remoteDir]);
      await git(repoDir, ['config', 'user.name', 'Atelier Test']);
      await git(repoDir, ['config', 'user.email', 'test@atelier.local']);
      writeFileSync(join(repoDir, 'src.txt'), 'v1\n', 'utf-8');
      await git(repoDir, ['add', '.']);
      await git(repoDir, ['commit', '-m', 'init']);
      await git(repoDir, ['push', '-u', 'origin', 'main']);

      await git(repoDir, ['checkout', '-b', 'feat/stream-test', 'main']);
      writeFileSync(join(repoDir, 'src.txt'), 'v2\n', 'utf-8');
      await git(repoDir, ['add', 'src.txt']);
      await git(repoDir, ['commit', '-m', 'feat: update src']);
      await git(repoDir, ['push', '-u', 'origin', 'feat/stream-test']);
      await git(repoDir, ['checkout', 'main']);

      const logStreams = createLogStreamService({ storageDir: logDir, flushIntervalMs: 10 });
      const repo = createMemoryRepo();
      const service = createBranchOrchestrationService({
        repo,
        logStreams,
        resolveProjectRoot: () => repoDir,
        resolveWorktreeRoot: () => worktreeRoot,
      });

      const logRoute = createLogStreamRoutes(logStreams);
      const waveRoute = createBranchOrchestrationRoutes(service);
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const parts = url.pathname.split('/').filter(Boolean);
        const ctx = { req, res, method: req.method ?? 'GET', url, parts };
        if (!logRoute(ctx) && !waveRoute(ctx)) {
          res.writeHead(404).end();
        }
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      try {
        // 1. Failing command run first, verify background snapshot records failure
        const wave1 = await service.createWave({
          projectId: 'proj-live',
          title: 'Live Verify Wave',
          parentBranch: 'main',
          tasks: [
            {
              id: 't-live',
              title: 'Stream test task',
              branchName: 'feat/stream-test',
              executor: 'local-worktree',
              exclusivePaths: ['src.txt'],
              sharedAppendPaths: [],
              verificationCommands: ['node -e "console.log(\'step-fail-msg\'); process.exit(1)"'],
              promptText: '',
              dependsOnTaskIds: [],
            },
          ],
        });

        const startFailRes = await fetch(
          `${baseUrl}/api/branch-orchestration/waves/${wave1.wave.id}/tasks/t-live/verify-start?projectId=proj-live`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
        );
        assert.equal(startFailRes.status, 200);
        const startedFail = (await startFailRes.json()) as {
          started: boolean;
          streamId: string;
        };
        assert.equal(startedFail.started, true);

        // Wait for background failure to settle
        for (let i = 0; i < 40; i += 1) {
          const detail = service.getWaveDetail('proj-live', wave1.wave.id);
          if (detail.taskVerifications?.['t-live']?.status === 'failed') break;
          await new Promise((r) => setTimeout(r, 50));
        }
        const failedDetail = service.getWaveDetail('proj-live', wave1.wave.id);
        assert.equal(failedDetail.taskVerifications?.['t-live']?.status, 'failed');

        // 2. Update task to a passing multi-step command and restart: snapshot must immediately switch to new running streamId
        service.upsertTask('proj-live', wave1.wave.id, {
          id: 't-live',
          title: 'Stream test task',
          branchName: 'feat/stream-test',
          executor: 'local-worktree',
          exclusivePaths: ['src.txt'],
          sharedAppendPaths: [],
          verificationCommands: [
            'node -e "console.log(\'live-step-1\')"',
            'node -e "setTimeout(() => console.log(\'live-step-2-ok\'), 120)"',
          ],
          promptText: '',
          dependsOnTaskIds: [],
        });

        const rerun = service.startVerifyTask('proj-live', wave1.wave.id, 't-live');
        assert.notEqual(rerun.streamId, startedFail.streamId);
        assert.equal(rerun.detail.taskVerifications?.['t-live']?.status, 'running');
        assert.equal(rerun.detail.taskVerifications?.['t-live']?.failedCommand, undefined);

        // Wait for background run to finish and read incremental log output over HTTP
        for (let i = 0; i < 50; i += 1) {
          const detail = service.getWaveDetail('proj-live', wave1.wave.id);
          if (detail.taskVerifications?.['t-live']?.status === 'succeeded') break;
          await new Promise((r) => setTimeout(r, 50));
        }

        const outRes = await fetch(`${baseUrl}/api/log-streams/${rerun.streamId}/output?offset=0`);
        assert.equal(outRes.status, 200);
        const outJson = (await outRes.json()) as { text: string; eof: boolean; status: string };
        assert.equal(outJson.status, 'succeeded');
        assert.equal(outJson.eof, true);
        assert.match(outJson.text, /live-step-1/);
        assert.match(outJson.text, /live-step-2-ok/);

        // 3. Test mid-flight cancellation restores task status instead of failing
        service.upsertTask('proj-live', wave1.wave.id, {
          id: 't-cancel',
          title: 'Long task',
          branchName: 'feat/stream-test',
          executor: 'local-worktree',
          exclusivePaths: ['src.txt'],
          sharedAppendPaths: [],
          verificationCommands: ['node -e "setTimeout(() => {}, 10000)"'],
          promptText: '',
          dependsOnTaskIds: [],
        });
        service.updateTaskStatus('proj-live', wave1.wave.id, 't-cancel', 'ready_for_verify');
        const cancelLaunch = service.startVerifyTask('proj-live', wave1.wave.id, 't-cancel');

        await new Promise((r) => setTimeout(r, 150));
        const cancelRes = await fetch(
          `${baseUrl}/api/log-streams/${cancelLaunch.streamId}/cancel`,
          { method: 'POST' },
        );
        assert.equal(cancelRes.status, 200);

        for (let i = 0; i < 30; i += 1) {
          const detail = service.getWaveDetail('proj-live', wave1.wave.id);
          if (detail.taskVerifications?.['t-cancel']?.status === 'cancelled') break;
          await new Promise((r) => setTimeout(r, 50));
        }
        const afterCancel = service.getWaveDetail('proj-live', wave1.wave.id);
        assert.equal(afterCancel.taskVerifications?.['t-cancel']?.status, 'cancelled');
        assert.equal(
          afterCancel.tasks.find((t) => t.id === 't-cancel')?.status,
          'ready_for_verify',
        );
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await logStreams.close();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
