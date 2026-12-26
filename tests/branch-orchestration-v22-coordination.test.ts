/**
 * @file 验证并行分支编排工作台 v2.2 Phase 2（波次时间线与验收整理台账）与 Phase 3（共性故障归因、主分支主工作区协调会话与父分支隔离流式同步）。
 * @implementation 覆盖 SQLite v33 迁移与分页过滤、analyzeVerificationFailure 归因纯函数、Markdown 验收摘要、协调会话创建/复用/非强切分支检测、真实临时 Git 仓库隔离 --no-ff 同步+推送+冲突中止以及 HTTP 协调路由集成测试。
 * @updated 2026-12-26T16:30:00+08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';
import {
  analyzeVerificationFailure,
  listWaveTimelineResponseSchema,
  openCoordinatorSessionResponseSchema,
  startSyncParentResponseSchema,
  type BranchTaskCard,
  type OrchestrationWave,
} from '#shared/branch-orchestration/index.js';
import { LATEST_SCHEMA_VERSION } from '#server/db/connection.js';
import { emptyDraft } from '#shared/types.js';
import { Store } from '#server/store.js';
import { createBranchCoordinationRoutes } from '#server/http/branch-orchestration/coordination-routes.js';
import { createLogStreamService } from '#server/modules/log-streams/index.js';
import {
  computeParentSyncStatus,
  createBranchOrchestrationService,
  formatWaveAcceptanceMarkdown,
  type CoordinatorSessionAdapter,
} from '#server/modules/branch-orchestration/index.js';

const execFileAsync = promisify(execFile);

async function gitCmd(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', cwd, ...args], {
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_AUTHOR_NAME: 'Test Bot',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test Bot',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
  return stdout.trim();
}

async function waitFor<T>(fn: () => T | null | undefined, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('Timed out waiting for condition');
}

describe('Phase 2 & 3: failure triage pure analysis', () => {
  it('flags likely_baseline when error references files outside exclusivePaths or sibling fails on same command', () => {
    const outsideTriage = analyzeVerificationFailure({
      commandResults: [
        {
          command: 'npm run check',
          exitCode: 1,
          output: 'server/core/shared-kernel.ts(42,10): error TS2339: Property missing',
          durationMs: 250,
          timedOut: false,
        },
      ],
      changedFiles: ['frontend/src/feature-a/index.ts'],
      exclusivePaths: ['frontend/src/feature-a/**'],
      sharedAppendPaths: [],
      outOfScopeFiles: [],
    });
    assert.equal(outsideTriage.kind, 'likely_baseline');
    assert.deepEqual(outsideTriage.referencedOutsidePaths, ['server/core/shared-kernel.ts']);

    const siblingTriage = analyzeVerificationFailure({
      commandResults: [
        {
          command: 'npm run check',
          exitCode: 1,
          output: 'frontend/src/feature-a/index.ts(10,2): error TS1005',
          durationMs: 120,
          timedOut: false,
        },
      ],
      changedFiles: ['frontend/src/feature-a/index.ts'],
      exclusivePaths: ['frontend/src/feature-a/**'],
      sharedAppendPaths: [],
      outOfScopeFiles: [],
      siblingFailedCommands: ['npm run check'],
    });
    assert.equal(siblingTriage.kind, 'likely_baseline');
    assert.ok(siblingTriage.reasons.some((r) => r.includes('npm run check')));
  });

  it('flags sub_branch when errors stay inside exclusivePaths or outOfScopeFiles exist', () => {
    const insideTriage = analyzeVerificationFailure({
      commandResults: [
        {
          command: 'npm test',
          exitCode: 1,
          output: 'FAIL frontend/src/feature-a/widget.tsx',
          durationMs: 100,
          timedOut: false,
        },
      ],
      changedFiles: ['frontend/src/feature-a/widget.tsx'],
      exclusivePaths: ['frontend/src/feature-a/**'],
      sharedAppendPaths: [],
      outOfScopeFiles: [],
    });
    assert.equal(insideTriage.kind, 'sub_branch');

    const oosTriage = analyzeVerificationFailure({
      commandResults: [],
      changedFiles: ['server/app.ts'],
      exclusivePaths: ['frontend/src/feature-a/**'],
      sharedAppendPaths: [],
      outOfScopeFiles: ['server/app.ts'],
    });
    assert.equal(oosTriage.kind, 'sub_branch');

    const absPathTriage = analyzeVerificationFailure({
      commandResults: [
        {
          command: 'npm run check',
          exitCode: 1,
          output: 'Error at /abs/workspace/repo/server/core/shared-kernel.ts:42:10',
          durationMs: 100,
          timedOut: false,
        },
      ],
      changedFiles: ['frontend/src/feature-a/index.ts'],
      exclusivePaths: ['frontend/src/feature-a/**'],
      sharedAppendPaths: [],
      outOfScopeFiles: [],
    });
    assert.equal(absPathTriage.kind, 'likely_baseline');
    assert.deepEqual(absPathTriage.referencedOutsidePaths, ['server/core/shared-kernel.ts']);
  });
});

describe('Phase 2: SQLite v33 migration, timeline pagination, and acceptance Markdown', () => {
  it('migrates to v33, supports timeline filtering/pagination, and formats acceptance ledger', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-v33-db-'));
    try {
      assert.equal(LATEST_SCHEMA_VERSION, 33);
      const db = new Store(dir);
      try {
        const repo = db.repos.branchOrchestration;
        const nowIso = '2026-12-26T10:00:00.000Z';
        db.put('projects', {
          id: 'proj-1',
          name: 'Test Project',
          path: dir,
          branch: 'feat/main',
          available: true,
          createdAt: nowIso,
        });
        const wave: OrchestrationWave = {
          id: 'wave-1',
          projectId: 'proj-1',
          title: 'Wave v2.2',
          parentBranch: 'feat/main',
          baseCommit: '1111111111111111111111111111111111111111',
          status: 'active',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const task: BranchTaskCard = {
          id: 'task-1',
          waveId: 'wave-1',
          title: 'Task A',
          branchName: 'feat/task-a',
          baseCommit: wave.baseCommit,
          executor: 'cloud-web',
          status: 'draft',
          exclusivePaths: ['frontend/src/a/**'],
          sharedAppendPaths: [],
          verificationCommands: ['npm test'],
          promptText: 'implement A',
          dependsOnTaskIds: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        repo.createWaveWithTasks(wave, [task]);

        const e1 = repo.appendEvent({
          waveId: wave.id,
          category: 'git',
          kind: 'wave_created',
          actor: 'user',
          title: '创建波次',
          commitSha: wave.baseCommit,
          createdAt: '2026-12-26T10:00:01.000Z',
        });
        const e2 = repo.appendEvent({
          waveId: wave.id,
          taskId: task.id,
          category: 'verify',
          kind: 'task_verify_failed',
          actor: 'system',
          title: '验收失败',
          logStreamId: 'ls_123',
          createdAt: '2026-12-26T10:00:02.000Z',
        });
        const e3 = repo.appendEvent({
          waveId: wave.id,
          taskId: task.id,
          category: 'coordination',
          kind: 'manual_note',
          actor: 'user',
          title: '[基线问题] 公共类型缺失',
          summary: '待主分支修复',
          createdAt: '2026-12-26T10:00:03.000Z',
        });

        // Page 1 (limit 2, newest first: e3, e2)
        const page1 = repo.listEventsByWave(wave.id, { limit: 2 });
        assert.equal(page1.events.length, 2);
        assert.equal(page1.events[0]?.id, e3.id);
        assert.equal(page1.events[1]?.id, e2.id);
        assert.equal(page1.hasMore, true);
        assert.equal(page1.nextBeforeId, e2.id);

        // Page 2 using beforeId cursor
        const page2 = repo.listEventsByWave(wave.id, {
          beforeId: page1.nextBeforeId ?? undefined,
          limit: 2,
        });
        assert.equal(page2.events.length, 1);
        assert.equal(page2.events[0]?.id, e1.id);
        assert.equal(page2.hasMore, false);

        // Category + taskId filter
        const coordOnly = repo.listEventsByWave(wave.id, {
          taskId: task.id,
          category: 'coordination',
        });
        assert.equal(coordOnly.events.length, 1);
        assert.equal(coordOnly.events[0]?.id, e3.id);

        const md = formatWaveAcceptanceMarkdown({ wave, tasks: [task], conflicts: [] }, [
          e3,
          e2,
          e1,
        ]);
        assert.match(md, /# 波次验收摘要：Wave v2\.2/);
        assert.match(md, /feat\/task-a/);
        assert.match(md, /\[基线问题\] 公共类型缺失/);
        assert.match(md, /log:`ls_123`/);
      } finally {
        db.db.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('Phase 3: coordinator session & isolated parent-to-subbranch sync', () => {
  it('reuses/creates main-worktree coordinator session, syncs parent with --no-ff push, aborts conflicts, and serves HTTP routes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-v22-sync-'));
    const remoteDir = join(root, 'remote.git');
    const repoDir = join(root, 'repo');
    const worktreeRoot = join(root, 'worktrees');
    const db = new Store(join(root, 'store'));
    const logStreams = createLogStreamService({ storageDir: join(root, 'logs') });
    let server: ReturnType<typeof createServer> | null = null;

    try {
      await gitCmd(root, ['init', '--bare', remoteDir]);
      await gitCmd(root, ['clone', remoteDir, repoDir]);
      await gitCmd(repoDir, ['config', 'user.name', 'Test Bot']);
      await gitCmd(repoDir, ['config', 'user.email', 'test@example.com']);
      await gitCmd(repoDir, ['config', 'commit.gpgSign', 'false']);
      await gitCmd(repoDir, ['checkout', '-b', 'main']);

      await writeFile(join(repoDir, 'base.txt'), 'v1\n');
      await writeFile(join(repoDir, 'shared.txt'), 'line1\n');
      await gitCmd(repoDir, ['add', '.']);
      await gitCmd(repoDir, ['commit', '-m', 'init']);
      await gitCmd(repoDir, ['push', '-u', 'origin', 'main']);
      const baseCommit = await gitCmd(repoDir, ['rev-parse', 'HEAD']);

      // Sub-branch 1: clean change on its own file
      await gitCmd(repoDir, ['checkout', '-b', 'feat/clean', 'main']);
      await writeFile(join(repoDir, 'clean.txt'), 'clean feature\n');
      await gitCmd(repoDir, ['add', '.']);
      await gitCmd(repoDir, ['commit', '-m', 'feat: clean']);
      await gitCmd(repoDir, ['push', '-u', 'origin', 'feat/clean']);
      const cleanCommit = await gitCmd(repoDir, ['rev-parse', 'HEAD']);

      // Sub-branch 2: edits shared.txt (will conflict with parent fix)
      await gitCmd(repoDir, ['checkout', '-b', 'feat/conflict', 'main']);
      await writeFile(join(repoDir, 'shared.txt'), 'subbranch-edit\n');
      await gitCmd(repoDir, ['add', '.']);
      await gitCmd(repoDir, ['commit', '-m', 'feat: conflict']);
      await gitCmd(repoDir, ['push', '-u', 'origin', 'feat/conflict']);
      const conflictCommit = await gitCmd(repoDir, ['rev-parse', 'HEAD']);

      // Return main worktree to parent branch 'main' and commit a baseline fix
      await gitCmd(repoDir, ['checkout', 'main']);
      await writeFile(join(repoDir, 'base.txt'), 'v2-baseline-fix\n');
      await writeFile(join(repoDir, 'shared.txt'), 'parent-fix\n');
      await gitCmd(repoDir, ['add', '.']);
      await gitCmd(repoDir, ['commit', '-m', 'fix: baseline']);
      await gitCmd(repoDir, ['push', 'origin', 'main']);
      const parentFixHead = await gitCmd(repoDir, ['rev-parse', 'HEAD']);

      const seedTime = '2026-12-26T10:00:00.000Z';
      db.put('projects', {
        id: 'proj-1',
        name: 'Sync Project',
        path: repoDir,
        branch: 'main',
        available: true,
        createdAt: seedTime,
      });
      // Store-backed session adapter satisfying coordinator_session_id FK
      const sessions = new Map<string, { id: string; archived: boolean; draft: string }>();
      let nextSeq = 1;
      const coordinatorSessionAdapter: CoordinatorSessionAdapter = {
        findReusableSession(_projectId, sessionId) {
          const s = sessions.get(sessionId);
          return s ? { id: s.id, archived: s.archived, existingDraftText: s.draft } : null;
        },
        createSession({ projectId, title, draftText }) {
          const id = `coord-sess-${nextSeq++}`;
          db.put('sessions', {
            id,
            projectId,
            title,
            status: 'active',
            sdkSessionId: null,
            createdAt: seedTime,
            updatedAt: seedTime,
            draft: { ...emptyDraft(), text: draftText },
          });
          sessions.set(id, { id, archived: false, draft: draftText });
          return { id };
        },
        updateSessionDraft(sessionId, draftText) {
          const s = sessions.get(sessionId);
          if (s) s.draft = draftText;
        },
      };

      const repo = db.repos.branchOrchestration;
      const service = createBranchOrchestrationService({
        repo,
        logStreams,
        coordinatorSessionAdapter,
        resolveProjectRoot: (pid) => (pid === 'proj-1' ? repoDir : null),
        resolveWorktreeRoot: () => worktreeRoot,
      });

      const created = await service.createWave({
        projectId: 'proj-1',
        title: 'Sync Wave',
        parentBranch: 'main',
        tasks: [
          {
            title: 'Clean Task',
            branchName: 'feat/clean',
            executor: 'cloud-web',
            exclusivePaths: ['clean.txt'],
            sharedAppendPaths: [],
            verificationCommands: ['true'],
            promptText: 'clean',
            dependsOnTaskIds: [],
          },
          {
            title: 'Conflict Task',
            branchName: 'feat/conflict',
            executor: 'cloud-web',
            exclusivePaths: ['shared.txt'],
            sharedAppendPaths: [],
            verificationCommands: ['true'],
            promptText: 'conflict',
            dependsOnTaskIds: [],
          },
        ],
      });

      const cleanTask = created.tasks.find((t) => t.branchName === 'feat/clean');
      const conflictTask = created.tasks.find((t) => t.branchName === 'feat/conflict');
      assert.ok(cleanTask && conflictTask);

      // Seed tasks' gitState to pre-fix commits
      repo.upsertTask({
        ...cleanTask,
        baseCommit,
        gitState: {
          remoteBranchExists: true,
          latestCommit: cleanCommit,
          aheadOfParent: 1,
          behindParent: 1,
        },
      });
      repo.upsertTask({
        ...conflictTask,
        baseCommit,
        gitState: {
          remoteBranchExists: true,
          latestCommit: conflictCommit,
          aheadOfParent: 1,
          behindParent: 1,
        },
      });

      // 1. Drift check detects both tasks behind parentFixHead
      const drift = await computeParentSyncStatus(
        repoDir,
        created.wave,
        repo.listTasksByWave(created.wave.id),
      );
      assert.ok(drift);
      assert.equal(drift.parentHead, parentFixHead);
      assert.equal(drift.outdatedTaskIds.length, 2);

      // 2. Coordinator session creation & reuse + log tail extraction
      const sampleLog = logStreams.create({
        projectId: 'proj-1',
        scopeKind: 'branch-task-verify',
        scopeId: `${created.wave.id}:${cleanTask.id}`,
        title: 'verify clean',
        steps: [{ id: 's1', label: 'check' }],
      });
      sampleLog.appendLine('Error: baseline schema mismatch in shared/types.ts');
      sampleLog.complete('failed');

      const opened1 = await service.openCoordinatorSession('proj-1', created.wave.id, {
        taskId: cleanTask.id,
        streamId: sampleLog.streamId,
        note: '请核查主分支公共类型',
      });
      assert.equal(opened1.reused, false);
      assert.equal(opened1.onParentBranch, true);
      assert.equal(opened1.currentBranch, 'main');
      assert.match(opened1.draftText, /baseline schema mismatch/);
      assert.match(opened1.draftText, /请核查主分支公共类型/);

      // Simulate user editing the unsent draft in the coordinator session
      const existingSession = sessions.get(opened1.sessionId);
      assert.ok(existingSession);
      existingSession.draft = '我的未发送排查笔记';

      // Reopening without explicit task/stream/note preserves unsent draft
      const opened2 = await service.openCoordinatorSession('proj-1', created.wave.id, {});
      assert.equal(opened2.reused, true);
      assert.equal(opened2.sessionId, opened1.sessionId);
      assert.equal(opened2.draftText, '我的未发送排查笔记');
      assert.equal(existingSession.draft, '我的未发送排查笔记');

      // Reopening with explicit note appends cleanly without wiping unsent draft
      const opened3 = await service.openCoordinatorSession('proj-1', created.wave.id, {
        note: '追加第二条失败线索',
      });
      assert.equal(opened3.reused, true);
      assert.match(opened3.draftText, /^我的未发送排查笔记/);
      assert.match(opened3.draftText, /---/);
      assert.match(opened3.draftText, /追加第二条失败线索/);

      // 3. HTTP route smoke test + parent sync execution
      const coordRoute = createBranchCoordinationRoutes(service);
      const srv = createServer(async (req: IncomingMessage, res: ServerResponse) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const parts = url.pathname.split('/').filter(Boolean);
        const handled = await coordRoute({
          req,
          res,
          method: req.method ?? 'GET',
          parts,
          url,
        });
        if (!handled) {
          res.statusCode = 404;
          res.end('not found');
        }
      });
      server = srv;
      await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
      const addr = srv.address();
      assert.ok(addr && typeof addr === 'object');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // POST /timeline/notes
      const noteRes = await fetch(
        `${baseUrl}/api/branch-orchestration/waves/${created.wave.id}/timeline/notes?projectId=proj-1`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            title: '确认父分支已提交修复',
            tag: 'baseline_issue',
          }),
        },
      );
      assert.equal(noteRes.status, 201);

      // POST /coordinator-session
      const coordHttpRes = await fetch(
        `${baseUrl}/api/branch-orchestration/waves/${created.wave.id}/coordinator-session?projectId=proj-1`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        },
      );
      assert.equal(coordHttpRes.status, 200);
      const coordPayload = openCoordinatorSessionResponseSchema.parse(await coordHttpRes.json());
      assert.equal(coordPayload.reused, true);

      // POST /sync-parent-start
      const syncHttpRes = await fetch(
        `${baseUrl}/api/branch-orchestration/waves/${created.wave.id}/sync-parent-start?projectId=proj-1`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pushRemote: true, reverifyAfterSync: false }),
        },
      );
      assert.equal(syncHttpRes.status, 202);
      const syncStart = startSyncParentResponseSchema.parse(await syncHttpRes.json());
      assert.equal(syncStart.alreadyRunning, false);

      // Wait for background sync to finish
      const finishedSnap = await waitFor(() => {
        const detail = service.getWaveDetail('proj-1', created.wave.id);
        const snap = detail.latestParentSync;
        return snap && snap.status !== 'running' ? snap : null;
      });

      assert.equal(finishedSnap.status, 'failed'); // 1 synced + 1 conflict
      const cleanRes = finishedSnap.results.find((r) => r.taskId === cleanTask.id);
      const conflictRes = finishedSnap.results.find((r) => r.taskId === conflictTask.id);
      assert.ok(cleanRes?.ok && cleanRes.pushed && cleanRes.mergedCommit);
      assert.ok(conflictRes && !conflictRes.ok);
      assert.deepEqual(conflictRes.conflictedFiles, ['shared.txt']);

      // Verify remote feat/clean actually received the non-ff merge commit (2 parents!)
      const remoteCleanHead = await gitCmd(remoteDir, ['rev-parse', 'refs/heads/feat/clean']);
      assert.equal(remoteCleanHead, cleanRes.mergedCommit);
      const parents = (
        await gitCmd(remoteDir, ['rev-list', '--parents', '-n', '1', remoteCleanHead])
      ).split(' ');
      assert.equal(parents.length, 3); // commit + 2 parents (--no-ff)
      assert.equal(parents[1], cleanCommit);
      assert.equal(parents[2], parentFixHead);

      // Verify main worktree remained 100% clean on 'main'
      assert.equal(await gitCmd(repoDir, ['branch', '--show-current']), 'main');
      assert.equal(await gitCmd(repoDir, ['status', '--porcelain']), '');

      // GET /timeline contains wave_created, coordinator events, manual note, parent_synced, parent_sync_conflict
      const tlHttpRes = await fetch(
        `${baseUrl}/api/branch-orchestration/waves/${created.wave.id}/timeline?projectId=proj-1`,
      );
      assert.equal(tlHttpRes.status, 200);
      const tlPayload = listWaveTimelineResponseSchema.parse(await tlHttpRes.json());
      const kinds = new Set(tlPayload.events.map((e) => e.kind));
      assert.ok(kinds.has('wave_created'));
      assert.ok(kinds.has('coordinator_session_created'));
      assert.ok(kinds.has('manual_note'));
      assert.ok(kinds.has('parent_synced'));
      assert.ok(kinds.has('parent_sync_conflict'));

      // 4. Verify invalid targetBranch fails fast before git commands and records parent_sync_failed
      const badTask: BranchTaskCard = {
        ...cleanTask,
        id: 'task-invalid-ref',
        branchName: 'feat/bad..ref',
        status: 'failed',
        cloudBinding: undefined,
      };
      repo.upsertTask(badTask);
      service.startSyncParentToSubBranches('proj-1', created.wave.id, {
        taskIds: [badTask.id],
        pushRemote: false,
        reverifyAfterSync: false,
      });
      const badSnap = await waitFor(() => {
        const snap = service.getWaveDetail('proj-1', created.wave.id).latestParentSync;
        return snap &&
          snap.results.some((r) => r.taskId === badTask.id) &&
          snap.status !== 'running'
          ? snap
          : null;
      });
      assert.equal(badSnap.status, 'failed');
      const badRes = badSnap.results.find((r) => r.taskId === badTask.id);
      assert.ok(badRes && !badRes.ok && badRes.error?.includes('非法 Git 引用'));
      const badEvents = repo.listEventsByWave(created.wave.id, { taskId: badTask.id }).events;
      assert.ok(badEvents.some((e) => e.kind === 'parent_sync_failed'));
    } finally {
      const activeServer = server;
      if (activeServer) {
        await new Promise<void>((resolve) => activeServer.close(() => resolve()));
      }
      await logStreams.close();
      db.db.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});
