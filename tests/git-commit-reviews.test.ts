/**
 * @file 验证 SQLite 迁移 0035、Git 提交审阅持久化仓储与 REST 路由（GET/PUT/DELETE）。
 * @implementation 覆盖迁移幂等性、项目/提交隔离、备注保留清理、外键级联删除及 HTTP 契约校验。
 * @updated 2026-12-29T03:45:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  gitCommitReviewClearResponseSchema,
  gitCommitReviewStateResponseSchema,
} from '#shared/git/commit-reviews.js';
import { LATEST_SCHEMA_VERSION } from '#server/db/connection.js';
import { applyGitCommitReviews } from '#server/db/migrations/apply-git-commit-reviews.js';
import { createGitRoutes } from '#server/http/git/routes.js';
import { createGitCommitReviewsService } from '#server/modules/git/index.js';
import { Store } from '#server/store.js';

const OID_A = 'a'.repeat(40);
const OID_B = 'b'.repeat(40);

async function withTempDir(work: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-git-commit-reviews-'));
  try {
    await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('migration 0035 sets fresh DB schema version to >= 35 and applies idempotently', async () => {
  await withTempDir(async (dir) => {
    assert.ok(LATEST_SCHEMA_VERSION >= 35);
    const store = new Store(dir);
    try {
      const readVersion = () => {
        const row = store.db.prepare('PRAGMA user_version').get() as
          | { user_version?: number }
          | undefined;
        return Number(row?.user_version ?? 0);
      };
      assert.equal(readVersion(), LATEST_SCHEMA_VERSION);

      applyGitCommitReviews(store.db.exec.bind(store.db));
      assert.equal(readVersion(), 35);
    } finally {
      store.db.close();
    }
  });
});

test('gitCommitReviews repository persists viewed files, isolates by project/commit, preserves notes on clear, and cascades on project delete', async () => {
  await withTempDir(async (dir) => {
    const store = new Store(dir);
    try {
      const insertProject = store.db.prepare('INSERT INTO projects (id, data) VALUES (?, ?)');
      const p1 = { id: 'proj-1', name: 'P1', path: join(dir, 'p1') };
      const p2 = { id: 'proj-2', name: 'P2', path: join(dir, 'p2') };
      insertProject.run(p1.id, JSON.stringify(p1));
      insertProject.run(p2.id, JSON.stringify(p2));
      const repo = store.repos.gitCommitReviews;

      const savedA = repo.upsertFileReview(p1.id, OID_A, {
        filePath: 'src/app.ts',
        viewed: true,
      });
      assert.equal(savedA.viewed, true);
      assert.equal(savedA.note, '');

      const savedWithNote = repo.upsertFileReview(p1.id, OID_A, {
        filePath: 'src/auth.ts',
        viewed: true,
        note: 'Double check token expiry',
      });
      assert.equal(savedWithNote.note, 'Double check token expiry');

      // Other commit and other project remain isolated.
      repo.upsertFileReview(p1.id, OID_B, { filePath: 'src/app.ts', viewed: true });
      repo.upsertFileReview(p2.id, OID_A, { filePath: 'src/app.ts', viewed: true });

      assert.deepEqual(
        repo.listFilesByCommit(p1.id, OID_A).map((item) => [item.filePath, item.viewed, item.note]),
        [
          ['src/app.ts', true, ''],
          ['src/auth.ts', true, 'Double check token expiry'],
        ],
      );

      // Unmarking viewed on a row without notes removes it cleanly.
      repo.upsertFileReview(p1.id, OID_A, { filePath: 'src/app.ts', viewed: false });
      assert.deepEqual(
        repo.listFilesByCommit(p1.id, OID_A).map((item) => item.filePath),
        ['src/auth.ts'],
      );

      // Re-mark and clear viewed: note-less row is deleted, noted row keeps its note with viewed=false.
      repo.upsertFileReview(p1.id, OID_A, { filePath: 'src/app.ts', viewed: true });
      const cleared = repo.clearCommitViewed(p1.id, OID_A);
      assert.equal(cleared, 2);
      assert.deepEqual(
        repo.listFilesByCommit(p1.id, OID_A).map((item) => [item.filePath, item.viewed, item.note]),
        [['src/auth.ts', false, 'Double check token expiry']],
      );

      // Other commit & project untouched.
      assert.equal(repo.listFilesByCommit(p1.id, OID_B).length, 1);
      assert.equal(repo.listFilesByCommit(p2.id, OID_A).length, 1);

      // Deleting project cascades and removes its review rows.
      store.db.prepare('DELETE FROM projects WHERE id = ?').run(p1.id);
      assert.equal(repo.listFilesByCommit(p1.id, OID_A).length, 0);
      assert.equal(repo.listFilesByCommit(p1.id, OID_B).length, 0);
      assert.equal(repo.listFilesByCommit(p2.id, OID_A).length, 1);
    } finally {
      store.db.close();
    }
  });
});

test('Git HTTP commit reviews routes support GET, PUT, DELETE and reject invalid OID', async () => {
  await withTempDir(async (dir) => {
    const store = new Store(dir);
    const project = { id: 'proj-demo', name: 'Demo', path: join(dir, 'demo') };
    store.db
      .prepare('INSERT INTO projects (id, data) VALUES (?, ?)')
      .run(project.id, JSON.stringify(project));
    const handler = createGitRoutes({
      store,
      commitReviews: createGitCommitReviewsService(store.repos.gitCommitReviews),
      worktrees: {} as never,
      commitAnalyses: {} as never,
      gateway: {} as never,
      desktopPaired: false,
      streams: new Set(),
      isShuttingDown: () => false,
    });

    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const parts = url.pathname.split('/').filter(Boolean);
        const handled = await handler({
          req,
          res,
          url,
          parts,
          method: req.method ?? 'GET',
        });
        if (!handled && !res.writableEnded) {
          res.statusCode = 404;
          res.end();
        }
      } catch (error) {
        res.statusCode = 400;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
      }
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const base = `http://127.0.0.1:${address.port}/api/projects/${project.id}/git/commits/${OID_A}/reviews`;

    try {
      // Initial GET is empty.
      const initial = gitCommitReviewStateResponseSchema.parse(await (await fetch(base)).json());
      assert.equal(initial.commitOid, OID_A);
      assert.deepEqual(initial.files, []);

      // PUT marks file viewed.
      const putRes = await fetch(base, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filePath: 'frontend/src/App.tsx', viewed: true }),
      });
      assert.equal(putRes.status, 200);

      // GET returns persisted viewed file.
      const afterPut = gitCommitReviewStateResponseSchema.parse(await (await fetch(base)).json());
      assert.equal(afterPut.files.length, 1);
      assert.equal(afterPut.files[0]?.filePath, 'frontend/src/App.tsx');
      assert.equal(afterPut.files[0]?.viewed, true);

      // DELETE clears viewed files.
      const delRes = await fetch(base, { method: 'DELETE' });
      assert.equal(delRes.status, 200);
      const cleared = gitCommitReviewClearResponseSchema.parse(await delRes.json());
      assert.equal(cleared.cleared, 1);

      const afterDelete = gitCommitReviewStateResponseSchema.parse(
        await (await fetch(base)).json(),
      );
      assert.deepEqual(afterDelete.files, []);

      // Invalid OID is rejected with 400.
      const badRes = await fetch(
        `http://127.0.0.1:${address.port}/api/projects/${project.id}/git/commits/not-a-valid-oid!/reviews`,
      );
      assert.equal(badRes.status, 400);
    } finally {
      server.close();
      store.db.close();
    }
  });
});
