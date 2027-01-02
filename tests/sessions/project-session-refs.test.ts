/**
 * @file 验证 v23 项目会话引用表迁移幂等性、双写兼容、级联清理与列表读取切流。
 * @implementation 在临时 SQLite 副本上构造全量边界样本并重复触发 v22→v23 迁移，同时通过真实 HTTP 接口验证读取已切至 project_session_refs。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { removeTranscriptSchema } from '../fixtures/legacy-workbench-database.js';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { channelAssistantProjectId } from '../../shared/channels/channels.js';
import { emptyDraft, now, type Project, type Session } from '../../shared/types.js';
import { createApp } from '../../server/app.js';
import { LATEST_SCHEMA_VERSION, Store } from '../../server/store.js';

function makeProject(root: string, name: string, id: string = randomUUID()): Project {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  return {
    id,
    name,
    path,
    branch: '',
    available: true,
    createdAt: now(),
  };
}

function makeSession(overrides: Partial<Session> & { id: string; projectId: string }): Session {
  const at = now();
  return {
    title: '测试会话',
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: emptyDraft(),
    ...overrides,
  };
}

test('v23 migration backfills valid project refs, excludes special/orphan rows, and is idempotent on replay', () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-project-session-refs-migration-'));
  const dataDir = join(root, 'data');
  try {
    const first = new Store(dataDir);
    const projectA = makeProject(root, 'proj-a');
    const projectB = makeProject(root, 'proj-b');
    const assistantProject = makeProject(root, 'assistant', channelAssistantProjectId);
    const missingProjectId = randomUUID();

    const normalA = makeSession({ id: randomUUID(), projectId: projectA.id, title: 'Normal A' });
    const archivedB = makeSession({
      id: randomUUID(),
      projectId: projectB.id,
      title: 'Archived B',
      status: 'archived',
    });
    const promotedSideChat = makeSession({
      id: randomUUID(),
      projectId: projectA.id,
      title: 'Promoted Side Chat',
    });
    const unpromotedSideChat = makeSession({
      id: randomUUID(),
      projectId: projectA.id,
      title: 'Unpromoted Side Chat',
    });
    const assistantSession = makeSession({
      id: randomUUID(),
      projectId: channelAssistantProjectId,
      title: 'Telegram Assistant',
    });
    const orphanSession = makeSession({
      id: randomUUID(),
      projectId: missingProjectId,
      title: 'Orphan Session',
    });
    const unfinishedFork = makeSession({
      id: randomUUID(),
      projectId: projectA.id,
      title: 'Unfinished Fork',
      creatingFork: true,
    });
    const nonTextCreatedAtId = randomUUID();

    try {
      first.put('projects', projectA);
      first.put('projects', projectB);
      first.put('projects', assistantProject);
      for (const session of [
        normalA,
        archivedB,
        promotedSideChat,
        unpromotedSideChat,
        assistantSession,
        orphanSession,
        unfinishedFork,
      ]) {
        first.put('sessions', session);
      }
      removeTranscriptSchema(first.db);
      // Insert a raw legacy session JSON whose createdAt is non-text to verify STRICT fallback.
      first.db.prepare('INSERT INTO sessions (id, data) VALUES (?, ?)').run(
        nonTextCreatedAtId,
        JSON.stringify({
          id: nonTextCreatedAtId,
          projectId: projectA.id,
          title: 'Legacy Malformed Timestamp',
          status: 'active',
          sdkSessionId: null,
          createdAt: 12345,
          updatedAt: now(),
          draft: emptyDraft(),
        }),
      );

      first.sideChats.insert({
        sessionId: promotedSideChat.id,
        parentSessionId: normalA.id,
        projectId: projectA.id,
        mode: 'discussion',
        createdAt: now(),
        promoted: true,
        empty: true,
        requestedAnchorMessageId: null,
        anchorMessageId: null,
        contextState: 'none',
        seed: { version: 1, history: [], toolReceipts: [] },
        routeKey: null,
      });
      first.sideChats.insert({
        sessionId: unpromotedSideChat.id,
        parentSessionId: normalA.id,
        projectId: projectA.id,
        mode: 'discussion',
        createdAt: now(),
        promoted: false,
        empty: true,
        requestedAnchorMessageId: null,
        anchorMessageId: null,
        contextState: 'none',
        seed: { version: 1, history: [], toolReceipts: [] },
        routeKey: null,
      });

      // Simulate a v22 database copy before v23 migration runs.
      first.db.exec('DROP TABLE project_session_refs; PRAGMA user_version = 22;');
      assert.equal(first.db.prepare('PRAGMA user_version').get()?.user_version, 22);
    } finally {
      first.close();
    }

    // First upgrade: v22 -> v23
    const upgraded = new Store(dataDir);
    try {
      assert.equal(
        upgraded.db.prepare('PRAGMA user_version').get()?.user_version,
        LATEST_SCHEMA_VERSION,
      );
      upgraded.assertForeignKeyIntegrity();

      const refsA = new Set(upgraded.projectSessionRefs.listSessionIdsByProject(projectA.id));
      assert.deepEqual(
        refsA,
        new Set([normalA.id, promotedSideChat.id, nonTextCreatedAtId]),
        'Project A should include normal, promoted side chat, and malformed-createdAt valid sessions only',
      );

      const refsB = upgraded.projectSessionRefs.listSessionIdsByProject(projectB.id);
      assert.deepEqual(refsB, [archivedB.id]);

      assert.deepEqual(
        upgraded.projectSessionRefs.listSessionIdsByProject(channelAssistantProjectId),
        [],
        'channel-assistant must be excluded from project_session_refs',
      );
      assert.equal(upgraded.projectSessionRefs.has(projectA.id, unpromotedSideChat.id), false);
      assert.equal(upgraded.projectSessionRefs.has(projectA.id, unfinishedFork.id), false);
      assert.deepEqual(upgraded.projectSessionRefs.listProjectIdsBySession(orphanSession.id), []);

      // Orphan session record itself must remain untouched in sessions.
      const preservedOrphan = upgraded.get('sessions', orphanSession.id);
      assert.equal(preservedOrphan.projectId, missingProjectId);

      // Non-text createdAt must fall back cleanly to empty string in STRICT table.
      const malformedRow = upgraded.db
        .prepare('SELECT created_at FROM project_session_refs WHERE session_id = ?')
        .get(nonTextCreatedAtId);
      assert.equal(malformedRow?.created_at, '');

      // Re-run v23 migration without dropping the table to verify idempotency.
      removeTranscriptSchema(upgraded.db);
      upgraded.db.exec('PRAGMA user_version = 22;');
    } finally {
      upgraded.close();
    }

    const replayed = new Store(dataDir);
    try {
      assert.equal(
        replayed.db.prepare('PRAGMA user_version').get()?.user_version,
        LATEST_SCHEMA_VERSION,
      );
      replayed.assertForeignKeyIntegrity();
      const countRow = replayed.db
        .prepare('SELECT COUNT(*) AS total FROM project_session_refs')
        .get();
      assert.equal(countRow?.total, 4);
      assert.deepEqual(
        new Set(replayed.projectSessionRefs.listSessionIdsByProject(projectA.id)),
        new Set([normalA.id, promotedSideChat.id, nonTextCreatedAtId]),
      );
      assert.deepEqual(replayed.projectSessionRefs.listSessionIdsByProject(projectB.id), [
        archivedB.id,
      ]);
    } finally {
      replayed.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('dual-write, deletion cascade, and project session list read cutover via HTTP', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-project-session-refs-http-'));
  const dataDir = join(root, 'data');
  const projectDir = join(root, 'workspace-a');
  mkdirSync(projectDir, { recursive: true });

  const app = await createApp({ root, data: dataDir });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;

  try {
    const bootRes = (await fetch(`${origin}/api/bootstrap`).then((r) => r.json())) as {
      csrfToken: string;
    };
    const headers = {
      'Content-Type': 'application/json',
      'X-Atelier-Token': bootRes.csrfToken,
    };

    // 1. Bind a real project
    const bindRes = (await fetch(`${origin}/api/projects`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ path: projectDir }),
    }).then((r) => r.json())) as { project: Project };
    const projectId = bindRes.project.id;

    // 2. Create session with draftId (idempotent dual-write)
    const draftId = randomUUID();
    const created1 = (await fetch(`${origin}/api/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ projectId, title: 'Draft One', draftId }),
    }).then((r) => r.json())) as { session: Session };
    const created2 = (await fetch(`${origin}/api/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ projectId, title: 'Draft One', draftId }),
    }).then((r) => r.json())) as { session: Session };
    assert.equal(created1.session.id, draftId);
    assert.equal(created2.session.id, draftId);
    assert.equal(app.store.projectSessionRefs.has(projectId, draftId), true);

    // 3. Seed an orphan session (in sessions table with non-existent projectId, no ref)
    const orphanId = randomUUID();
    app.store.put(
      'sessions',
      makeSession({ id: orphanId, projectId: randomUUID(), title: 'Orphan' }),
    );

    // 4. Verify GET /api/sessions?projectId=... and GET /api/bootstrap read from project_session_refs
    const list1 = (await fetch(`${origin}/api/sessions?projectId=${projectId}`).then((r) =>
      r.json(),
    )) as { items: Session[] };
    assert.deepEqual(
      list1.items.map((item) => item.id),
      [draftId],
    );

    const boot1 = (await fetch(`${origin}/api/bootstrap`).then((r) => r.json())) as {
      sessions: Session[];
    };
    assert.equal(
      boot1.sessions.some((item) => item.id === draftId),
      true,
    );
    assert.equal(
      boot1.sessions.some((item) => item.id === orphanId),
      false,
      'orphan session without project_session_refs must not appear in bootstrap.sessions',
    );

    // 5. Detaching the ref removes it from project list even while sessions.data.projectId remains
    assert.equal(app.store.projectSessionRefs.detach(projectId, draftId), true);
    const listAfterDetach = (await fetch(`${origin}/api/sessions?projectId=${projectId}`).then(
      (r) => r.json(),
    )) as { items: Session[] };
    assert.deepEqual(listAfterDetach.items, []);
    assert.equal(app.store.get('sessions', draftId).projectId, projectId);

    // 6. Re-attach and accept deletion and immediately detach project_session_refs
    app.store.projectSessionRefs.attach(projectId, draftId, created1.session.createdAt);
    assert.equal(app.store.projectSessionRefs.has(projectId, draftId), true);
    const { version } = await fetch(`${origin}/api/sessions/${draftId}/deletion-preview`).then(
      (r) => r.json(),
    );
    const delRes = await fetch(`${origin}/api/sessions/${draftId}`, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ version }),
    });
    assert.equal(delRes.status, 202);
    assert.equal(app.store.projectSessionRefs.has(projectId, draftId), false);
    app.store.assertForeignKeyIntegrity();
  } finally {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  }
});
