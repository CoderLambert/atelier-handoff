/**
 * @file 验证 v28 工作树可读目录名迁移、安全路径清洗及多会话共享绑定。
 * @implementation 覆盖旧表升级幂等性、非法路径字符过滤、历史 UUID 回退以及同一工作树绑定多个原子会话。
 * @updated 2027-01-01T11:02:00-08:00
 */
import { removeTranscriptSchema } from '../fixtures/legacy-workbench-database.js';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';
import {
  formatReadableWorktreeDirectoryName,
  linkedWorktreePath,
  worktreePath,
} from '#server/modules/git/worktree/guards.js';
import type { Project, Session } from '#shared/types.js';

function makeProject(id: string): Project {
  return {
    id,
    name: 'atelier-handoff',
    path: '/tmp/atelier-repo',
    branch: 'main',
    available: true,
    createdAt: '2026-12-07T00:00:00Z',
  };
}

function makeSession(id: string): Session {
  return {
    id,
    projectId: null,
    title: 'Ticket Stage Session',
    status: 'active',
    sdkSessionId: null,
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
    draft: { text: '', contextPaths: [], attachmentIds: [], mode: 'readonly' },
  };
}

test('formatReadableWorktreeDirectoryName sanitizes labels and prevents path traversal', () => {
  const id = 'a9c2f012-1234-4567-89ab-cdef01234567';
  assert.equal(
    formatReadableWorktreeDirectoryName(id, 'atelier-handoff / T-001'),
    'atelier-handoff-t-001-a9c2f012',
  );
  assert.equal(formatReadableWorktreeDirectoryName(id, '../../etc/passwd'), 'etc-passwd-a9c2f012');
  assert.equal(formatReadableWorktreeDirectoryName(id, '...///'), null);
  assert.equal(formatReadableWorktreeDirectoryName(id, undefined), null);
  assert.equal(linkedWorktreePath('/data/worktrees', id, null), '/data/worktrees/' + id);
  assert.equal(
    linkedWorktreePath('/data/worktrees', id, 'atelier-t-001-a9c2f012'),
    '/data/worktrees/atelier-t-001-a9c2f012',
  );
});

test('v28 migration persists directoryName, preserves legacy UUID fallback, and supports multi-session worktree binding', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-wt-dir-'));
  try {
    const store = new Store(dir);
    try {
      const version = store.db.prepare('PRAGMA user_version').get() as { user_version?: number };
      assert.equal(version.user_version, LATEST_SCHEMA_VERSION);
      assert.ok(LATEST_SCHEMA_VERSION >= 28);

      const projectId = randomUUID();
      const project = makeProject(projectId);
      store.put('projects', project);

      const legacyId = randomUUID();
      const readableId = randomUUID();
      const readableName = formatReadableWorktreeDirectoryName(readableId, 'atelier T-001');
      assert.ok(readableName);

      store.gitWorktrees.saveWorktree({
        id: legacyId,
        projectId,
        repositoryId: 'repo-1',
        mode: 'linked',
        branch: 'feat/legacy',
        directoryName: null,
        directoryIdentity: null,
        adminIdentity: null,
        snapshotId: null,
        snapshotDigest: null,
        retained: null,
        rebuildable: [],
      });
      store.gitWorktrees.saveWorktree({
        id: readableId,
        projectId,
        repositoryId: 'repo-1',
        mode: 'linked',
        branch: 'ticket/t-001',
        directoryName: readableName,
        directoryIdentity: null,
        adminIdentity: null,
        snapshotId: null,
        snapshotDigest: null,
        retained: null,
        rebuildable: [],
      });

      const loadedLegacy = store.gitWorktrees.byId(legacyId);
      const loadedReadable = store.gitWorktrees.byId(readableId);
      assert.ok(loadedLegacy);
      assert.ok(loadedReadable);
      assert.equal(worktreePath('/managed', project, loadedLegacy), `/managed/${legacyId}`);
      assert.equal(worktreePath('/managed', project, loadedReadable), `/managed/${readableName}`);

      // Bind two stage sessions (Plan + Implement) to the same ticket worktree
      const planSessionId = randomUUID();
      const implSessionId = randomUUID();
      store.put('sessions', makeSession(planSessionId));
      store.put('sessions', makeSession(implSessionId));
      store.gitWorktrees.bind(planSessionId, readableId);
      store.gitWorktrees.bind(implSessionId, readableId);

      assert.equal(store.gitWorktrees.forSession(planSessionId)?.id, readableId);
      assert.equal(store.gitWorktrees.forSession(implSessionId)?.id, readableId);
      assert.deepEqual(
        store.gitWorktrees.sessions(readableId).sort(),
        [planSessionId, implSessionId].sort(),
      );

      // Idempotent v28 re-migration check: reset user_version to 27 and reopen
      removeTranscriptSchema(store.db);
      store.db.exec('PRAGMA user_version = 27');
    } finally {
      store.close();
    }

    const reopened = new Store(dir);
    try {
      const version = reopened.db.prepare('PRAGMA user_version').get() as { user_version?: number };
      assert.equal(version.user_version, LATEST_SCHEMA_VERSION);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
