/**
 * @file 验证 v29 项目工单迁移、仓储读写与 /tickets 位置白名单。
 * @implementation 覆盖工单序号分配、阶段与会话引用持久化、待介入计数及 v29 迁移幂等重放。
 * @updated 2027-01-01T15:00:00+08:00
 */
import { removeTranscriptSchema } from '../fixtures/legacy-workbench-database.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';
import { defaultTicketBranch, formatTicketCode } from '#shared/tickets/types.js';
import { isWorkspaceLocation } from '#shared/workspace/workspace-location.js';

test('workspace-location allows /tickets route', () => {
  assert.equal(isWorkspaceLocation('/tickets'), true);
});

test('v29 migration creates ticket tables, persists ticket/stages/sessionRefs, and replays idempotently', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tickets-repo-'));
  try {
    const store = new Store(dir);
    try {
      const version = store.db.prepare('PRAGMA user_version').get() as { user_version?: number };
      assert.equal(version.user_version, LATEST_SCHEMA_VERSION);
      assert.ok(LATEST_SCHEMA_VERSION >= 29);

      const projectId = randomUUID();
      const sessionId = randomUUID();
      const now = '2026-12-07T06:56:00Z';
      store.put('projects', {
        id: projectId,
        name: 'atelier-handoff',
        path: '/tmp/atelier-repo',
        branch: 'main',
        available: true,
        createdAt: now,
      });
      store.put('sessions', {
        id: sessionId,
        projectId: null,
        title: 'T-001 Plan',
        status: 'active',
        sdkSessionId: null,
        createdAt: now,
        updatedAt: now,
        draft: { text: '', contextPaths: [], attachmentIds: [], mode: 'readonly' },
      });

      const seq = store.tickets.nextSeq();
      assert.equal(seq, 1);
      const ticketId = randomUUID();
      const stageId = randomUUID();
      store.tickets.saveTicket({
        id: ticketId,
        seq,
        code: formatTicketCode(seq),
        title: '验证工单仓储',
        description: '测试持久化与引用查询',
        projectId,
        baseBranch: 'main',
        branch: defaultTicketBranch(seq),
        useWorktree: true,
        worktreeId: null,
        worktreeCleaned: false,
        status: 'needs_attention',
        attentionKind: 'gate',
        skipPlan: false,
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      });
      store.tickets.saveStage({
        id: stageId,
        ticketId,
        seq: 1,
        kind: 'plan',
        label: 'Plan',
        status: 'awaiting_gate',
        permissionTier: 'readonly',
        summary: '已完成方案分析',
        feedback: null,
        sessionId,
        createdAt: now,
        updatedAt: now,
      });
      store.tickets.attachSession({
        ticketId,
        stageId,
        sessionId,
        projectId,
        worktreeId: null,
        role: 'primary',
        createdAt: now,
      });

      assert.equal(store.tickets.nextSeq(), 2);
      assert.equal(store.tickets.countNeedsAttention(), 1);
      assert.deepEqual(store.tickets.listAllSessionIds(), [sessionId]);
      assert.equal(store.tickets.findSessionRef(sessionId)?.ticketId, ticketId);

      const detail = store.tickets.getDetail(ticketId);
      assert.ok(detail);
      assert.equal(detail.code, 'T-001');
      assert.equal(detail.branch, 'ticket/t-001');
      assert.equal(detail.stages.length, 1);
      assert.equal(detail.sessionRefs.length, 1);

      // Idempotent replay check
      removeTranscriptSchema(store.db);
      store.db.exec('PRAGMA user_version = 28');
    } finally {
      store.close();
    }

    const reopened = new Store(dir);
    try {
      const version = reopened.db.prepare('PRAGMA user_version').get() as { user_version?: number };
      assert.equal(version.user_version, LATEST_SCHEMA_VERSION);
      assert.equal(reopened.tickets.list().length, 1);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
