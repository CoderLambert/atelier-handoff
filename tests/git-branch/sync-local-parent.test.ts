/**
 * @file 验证云端 Preflight 阻断场景下的本地父分支安全快进同步与波次基线刷新。
 * @implementation 使用真实临时 Git 裸仓库、本地克隆、SQLite 仓储与 HTTP 路由覆盖未检出分支 refspec 快进、已检出干净工作区 ff-only 合并、脏工作区拦截、分叉保护、已同步幂等及服务/HTTP 闭环。
 * @updated 2027-01-02T12:25:00+08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';
import { Store } from '#server/store.js';
import { AppError } from '#shared/errors.js';
import { createBranchOrchestrationRoutes } from '#server/http/branch-orchestration/routes.js';
import { createBranchOrchestrationService } from '#server/modules/branch-orchestration/service.js';
import { syncLocalParentBranchResponseSchema } from '#shared/branch-orchestration/index.js';
import { syncLocalParentFastForward } from '../../server/modules/branch-orchestration/git/sync-local-parent.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Author',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test Author',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
  return stdout.trim();
}

async function createBehindRemoteFixture(options: { checkoutParent: boolean }) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-sync-local-parent-'));
  const bareDir = join(root, 'remote.git');
  const peerDir = join(root, 'peer');
  const localDir = join(root, 'local');

  await git(root, ['init', '--bare', bareDir]);
  await git(root, ['clone', bareDir, peerDir]);
  await git(peerDir, ['checkout', '-b', 'main']);
  await writeFile(join(peerDir, 'README.md'), 'init\n');
  await git(peerDir, ['add', 'README.md']);
  await git(peerDir, ['commit', '-m', 'init']);
  await git(peerDir, ['push', '-u', 'origin', 'main']);

  // Create parent epic branch and push initial commit
  await git(peerDir, ['checkout', '-b', 'eng/tests-layout/epic/main']);
  await writeFile(join(peerDir, 'epic.txt'), 'v1\n');
  await git(peerDir, ['add', 'epic.txt']);
  await git(peerDir, ['commit', '-m', 'epic v1']);
  await git(peerDir, ['push', '-u', 'origin', 'eng/tests-layout/epic/main']);
  const oldSha = await git(peerDir, ['rev-parse', 'HEAD']);

  // Local clones and creates local tracking branch for epic/main
  await git(root, ['clone', bareDir, localDir]);
  await git(localDir, [
    'checkout',
    '-b',
    'eng/tests-layout/epic/main',
    'origin/eng/tests-layout/epic/main',
  ]);
  if (!options.checkoutParent) {
    await git(localDir, ['checkout', 'main']);
  }

  // Peer advances origin/eng/tests-layout/epic/main by 2 commits
  await writeFile(join(peerDir, 'epic.txt'), 'v2\n');
  await git(peerDir, ['add', 'epic.txt']);
  await git(peerDir, ['commit', '-m', 'epic v2']);
  await writeFile(join(peerDir, 'epic.txt'), 'v3\n');
  await git(peerDir, ['add', 'epic.txt']);
  await git(peerDir, ['commit', '-m', 'epic v3']);
  await git(peerDir, ['push', 'origin', 'eng/tests-layout/epic/main']);
  const newSha = await git(peerDir, ['rev-parse', 'HEAD']);

  return {
    root,
    localDir,
    peerDir,
    oldSha,
    newSha,
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

describe('syncLocalParentFastForward', () => {
  test('fast-forwards an unchecked-out local parent branch via fetch_refspec without touching active branch', async () => {
    const fx = await createBehindRemoteFixture({ checkoutParent: false });
    try {
      const mainBefore = await git(fx.localDir, ['rev-parse', 'main']);
      const result = await syncLocalParentFastForward({
        repoPath: fx.localDir,
        parentBranch: 'eng/tests-layout/epic/main',
      });

      assert.equal(result.strategy, 'fetch_refspec');
      assert.equal(result.previousHead, fx.oldSha);
      assert.equal(result.newHead, fx.newSha);
      assert.equal(result.preflight.ok, true);
      assert.equal(result.preflight.behindCount, 0);
      assert.equal(
        await git(fx.localDir, ['rev-parse', 'refs/heads/eng/tests-layout/epic/main']),
        fx.newSha,
      );
      assert.equal(await git(fx.localDir, ['branch', '--show-current']), 'main');
      assert.equal(await git(fx.localDir, ['rev-parse', 'main']), mainBefore);
    } finally {
      await fx.cleanup();
    }
  });

  test('fast-forwards a checked-out clean local parent branch via worktree_ff_merge', async () => {
    const fx = await createBehindRemoteFixture({ checkoutParent: true });
    try {
      const result = await syncLocalParentFastForward({
        repoPath: fx.localDir,
        parentBranch: 'eng/tests-layout/epic/main',
      });

      assert.equal(result.strategy, 'worktree_ff_merge');
      assert.equal(result.previousHead, fx.oldSha);
      assert.equal(result.newHead, fx.newSha);
      assert.equal(result.preflight.ok, true);
      assert.equal(await git(fx.localDir, ['rev-parse', 'HEAD']), fx.newSha);
    } finally {
      await fx.cleanup();
    }
  });

  test('refuses to fast-forward when the checked-out parent worktree has uncommitted changes', async () => {
    const fx = await createBehindRemoteFixture({ checkoutParent: true });
    try {
      await writeFile(join(fx.localDir, 'epic.txt'), 'dirty uncommitted edit\n');
      await assert.rejects(
        () =>
          syncLocalParentFastForward({
            repoPath: fx.localDir,
            parentBranch: 'eng/tests-layout/epic/main',
          }),
        (err: unknown) =>
          err instanceof Error &&
          'code' in err &&
          (err as { code?: string }).code === 'LOCAL_PARENT_WORKTREE_DIRTY',
      );
      assert.equal(await git(fx.localDir, ['rev-parse', 'HEAD']), fx.oldSha);
    } finally {
      await fx.cleanup();
    }
  });

  test('refuses to fast-forward when local parent branch has unpushed commits (diverged)', async () => {
    const fx = await createBehindRemoteFixture({ checkoutParent: true });
    try {
      await writeFile(join(fx.localDir, 'local-only.txt'), 'ahead commit\n');
      await git(fx.localDir, ['add', 'local-only.txt']);
      await git(fx.localDir, ['commit', '-m', 'local ahead']);

      await assert.rejects(
        () =>
          syncLocalParentFastForward({
            repoPath: fx.localDir,
            parentBranch: 'eng/tests-layout/epic/main',
          }),
        (err: unknown) =>
          err instanceof Error &&
          'code' in err &&
          (err as { code?: string }).code === 'LOCAL_PARENT_DIVERGED',
      );
    } finally {
      await fx.cleanup();
    }
  });

  test('returns already_synced when local parent branch already matches remote', async () => {
    const fx = await createBehindRemoteFixture({ checkoutParent: false });
    try {
      await syncLocalParentFastForward({
        repoPath: fx.localDir,
        parentBranch: 'eng/tests-layout/epic/main',
      });
      const second = await syncLocalParentFastForward({
        repoPath: fx.localDir,
        parentBranch: 'eng/tests-layout/epic/main',
      });
      assert.equal(second.strategy, 'already_synced');
      assert.equal(second.previousHead, fx.newSha);
      assert.equal(second.newHead, fx.newSha);
      assert.equal(second.preflight.ok, true);
    } finally {
      await fx.cleanup();
    }
  });
});

describe('POST /api/branch-orchestration/waves/:waveId/sync-local-parent', () => {
  test('syncs local parent branch, updates wave and unlaunched draft task baseCommit, preserves running task baseCommit, and appends sync event', async () => {
    const fx = await createBehindRemoteFixture({ checkoutParent: false });
    const dbDir = join(fx.root, 'db');
    const store = new Store(dbDir);
    const project = {
      id: 'proj-sync-test',
      name: 'sync-test',
      path: fx.localDir,
      branch: 'main',
      available: true,
      createdAt: new Date().toISOString(),
    };
    store.put('projects', project);
    const service = createBranchOrchestrationService({
      repo: store.repos.branchOrchestration,
      resolveProjectRoot: (id) => (id === project.id ? fx.localDir : null),
      resolveBaseCommit: async () => fx.oldSha,
    });
    const handler = createBranchOrchestrationRoutes(service);
    const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const parts = url.pathname.split('/').filter(Boolean);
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
      }
    });

    try {
      const created = await service.createWave({
        projectId: project.id,
        title: 'Wave 3',
        parentBranch: 'eng/tests-layout/epic/main',
        tasks: [
          {
            id: 'task-draft',
            title: 'Draft task',
            branchName: 'eng/tests-layout/refactor/w3-draft',
            executor: 'cloud-web',
            exclusivePaths: ['tests/a.test.ts'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'Draft prompt',
            dependsOnTaskIds: [],
          },
          {
            id: 'task-running',
            title: 'Running task',
            branchName: 'eng/tests-layout/refactor/w3-running',
            executor: 'cloud-web',
            exclusivePaths: ['tests/b.test.ts'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'Running prompt',
            dependsOnTaskIds: [],
          },
        ],
      });
      service.updateTaskStatus(project.id, created.wave.id, 'task-running', 'running');

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const { port } = server.address() as AddressInfo;

      const resp = await fetch(
        `http://127.0.0.1:${port}/api/branch-orchestration/waves/${created.wave.id}/sync-local-parent?projectId=${encodeURIComponent(project.id)}`,
        { method: 'POST' },
      );
      assert.equal(resp.status, 200);
      const parsed = syncLocalParentBranchResponseSchema.parse(await resp.json());

      assert.equal(parsed.strategy, 'fetch_refspec');
      assert.equal(parsed.previousHead, fx.oldSha);
      assert.equal(parsed.newHead, fx.newSha);
      assert.equal(parsed.preflight.ok, true);
      assert.equal(parsed.detail.wave.baseCommit, fx.newSha);

      const draftTask = parsed.detail.tasks.find((t) => t.id === 'task-draft');
      const runningTask = parsed.detail.tasks.find((t) => t.id === 'task-running');
      assert.equal(draftTask?.baseCommit, fx.newSha);
      assert.equal(runningTask?.baseCommit, fx.oldSha);

      const { events } = store.repos.branchOrchestration.listEventsByWave(created.wave.id, {
        limit: 20,
      });
      assert.ok(events.some((e) => e.category === 'git' && e.kind === 'local_parent_synced'));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      store.close();
      await fx.cleanup();
    }
  });

  test('fast-forwards when parent branch is checked out in a linked worktree and returns 409 when dirty', async () => {
    const fx = await createBehindRemoteFixture({ checkoutParent: false });
    const linkedWtDir = join(fx.root, 'linked-wt');
    const dbDir = join(fx.root, 'db-wt');
    const store = new Store(dbDir);
    const project = {
      id: 'proj-sync-wt',
      name: 'sync-wt',
      path: fx.localDir,
      branch: 'main',
      available: true,
      createdAt: new Date().toISOString(),
    };
    store.put('projects', project);
    const service = createBranchOrchestrationService({
      repo: store.repos.branchOrchestration,
      resolveProjectRoot: (id) => (id === project.id ? fx.localDir : null),
      resolveBaseCommit: async () => fx.oldSha,
    });
    const handler = createBranchOrchestrationRoutes(service);
    const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const parts = url.pathname.split('/').filter(Boolean);
      try {
        const handled = await handler({ req, res, method: req.method ?? 'GET', parts, url });
        if (!handled) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Not found' }));
        }
      } catch (err) {
        if (err instanceof AppError) {
          res.statusCode = err.status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ code: err.code, error: err.message }));
        } else {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(err) }));
        }
      }
    });

    try {
      await git(fx.localDir, ['worktree', 'add', linkedWtDir, 'eng/tests-layout/epic/main']);
      const created = await service.createWave({
        projectId: project.id,
        title: 'Wave WT',
        parentBranch: 'eng/tests-layout/epic/main',
        tasks: [],
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const { port } = server.address() as AddressInfo;

      // Dirty linked worktree must fail closed with 409 LOCAL_PARENT_WORKTREE_DIRTY
      await writeFile(join(linkedWtDir, 'epic.txt'), 'dirty in linked wt\n');
      const dirtyResp = await fetch(
        `http://127.0.0.1:${port}/api/branch-orchestration/waves/${created.wave.id}/sync-local-parent?projectId=${encodeURIComponent(project.id)}`,
        { method: 'POST' },
      );
      assert.equal(dirtyResp.status, 409);
      const dirtyBody = (await dirtyResp.json()) as { code?: string };
      assert.equal(dirtyBody.code, 'LOCAL_PARENT_WORKTREE_DIRTY');

      // Clean linked worktree then fast-forwards cleanly via worktree_ff_merge
      await git(linkedWtDir, ['checkout', '--', 'epic.txt']);
      const cleanResp = await fetch(
        `http://127.0.0.1:${port}/api/branch-orchestration/waves/${created.wave.id}/sync-local-parent?projectId=${encodeURIComponent(project.id)}`,
        { method: 'POST' },
      );
      assert.equal(cleanResp.status, 200);
      const parsed = syncLocalParentBranchResponseSchema.parse(await cleanResp.json());
      assert.equal(parsed.strategy, 'worktree_ff_merge');
      assert.equal(parsed.newHead, fx.newSha);
      assert.equal(await git(linkedWtDir, ['rev-parse', 'HEAD']), fx.newSha);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      store.close();
      await fx.cleanup();
    }
  });
});
