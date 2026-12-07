/**
 * @file 验证项目工单 HTTP 路由、bootstrap 角标计数与会话列表隔离的端到端链路。
 * @implementation 启动真实 createApp 实例，验证工单 CRUD、状态动作以及工单原子会话不泄露到项目会话列表但可读快照。
 * @updated 2026-12-07T07:09:00-06:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '#server/app.js';

async function listen(app: Awaited<ReturnType<typeof createApp>>) {
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP port');
  return `http://127.0.0.1:${address.port}`;
}

test('tickets HTTP API supports CRUD, lifecycle transitions, bootstrap attention badge, and hides ticket sessions from default lists', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tickets-http-'));
  const projectDir = join(dir, 'sample-project');
  mkdirSync(projectDir, { recursive: true });
  const app = await createApp({ data: dir, root: dir });

  try {
    const baseUrl = await listen(app);
    const bootRes = await fetch(`${baseUrl}/api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = (await bootRes.json()) as {
      csrfToken: string;
      ticketsNeedsAttentionCount: number;
      sessions: Array<{ id: string }>;
    };
    assert.equal(boot.ticketsNeedsAttentionCount, 0);

    const headers = {
      'content-type': 'application/json',
      'x-atelier-token': boot.csrfToken,
    };

    const projectId = randomUUID();
    app.store.put('projects', {
      id: projectId,
      name: 'atelier-handoff',
      path: projectDir,
      branch: 'main',
      available: true,
      createdAt: '2026-12-07T00:00:00Z',
    });

    // 1. Create ticket via POST /api/tickets
    const createRes = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'HTTP 链路验证工单',
        description: '测试端到端工单接口与隔离性',
        projectId,
        baseBranch: 'main',
        skipPlan: false,
        useWorktree: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = (await createRes.json()) as {
      ticket: { id: string; code: string; status: string; stages: Array<{ id: string }> };
      needsAttentionCount: number;
    };
    assert.equal(createdBody.ticket.code, 'T-001');
    assert.equal(createdBody.ticket.status, 'backlog');

    // 2. Patch ticket metadata
    const patchRes = await fetch(`${baseUrl}/api/tickets/${createdBody.ticket.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ title: 'HTTP 链路验证工单（已更新）' }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as { ticket: { title: string } };
    assert.equal(patched.ticket.title, 'HTTP 链路验证工单（已更新）');

    // 3. Attach a ticket atomic session & mark ticket needs_attention -> verify bootstrap & /api/sessions hide it while /api/sessions/:id serves it
    const ticketSessionId = randomUUID();
    const now = '2026-12-07T07:09:00Z';
    app.store.put('sessions', {
      id: ticketSessionId,
      projectId: null,
      title: 'T-001 · Plan',
      status: 'active',
      sdkSessionId: null,
      createdAt: now,
      updatedAt: now,
      draft: { text: '', contextPaths: [], attachmentIds: [], mode: 'readonly' },
    });
    const stageId = createdBody.ticket.stages[0]!.id;
    app.store.tickets.attachSession({
      ticketId: createdBody.ticket.id,
      stageId,
      sessionId: ticketSessionId,
      projectId,
      worktreeId: null,
      role: 'primary',
      createdAt: now,
    });
    const current = app.store.tickets.get(createdBody.ticket.id)!;
    app.store.tickets.saveTicket({
      ...current,
      status: 'needs_attention',
      attentionKind: 'gate',
      updatedAt: now,
    });

    const bootAfter = (await (await fetch(`${baseUrl}/api/bootstrap`)).json()) as {
      ticketsNeedsAttentionCount: number;
      sessions: Array<{ id: string }>;
    };
    assert.equal(bootAfter.ticketsNeedsAttentionCount, 1);
    assert.equal(
      bootAfter.sessions.some((s) => s.id === ticketSessionId),
      false,
    );

    const sessionsList = (await (await fetch(`${baseUrl}/api/sessions`)).json()) as {
      items: Array<{ id: string }>;
    };
    assert.equal(
      sessionsList.items.some((s) => s.id === ticketSessionId),
      false,
    );

    // Embedded drawer reads ticket session snapshot directly via GET /api/sessions/:id
    const snapRes = await fetch(`${baseUrl}/api/sessions/${ticketSessionId}`);
    assert.equal(snapRes.status, 200);
    const snap = (await snapRes.json()) as {
      session: { id: string };
      project: { id: string } | null;
    };
    assert.equal(snap.session.id, ticketSessionId);
    assert.equal(snap.project?.id, projectId);

    // 4. Accept -> done -> bootstrap badge drops to 0
    const acceptRes = await fetch(`${baseUrl}/api/tickets/${createdBody.ticket.id}/accept`, {
      method: 'POST',
      headers,
    });
    assert.equal(acceptRes.status, 200);
    const accepted = (await acceptRes.json()) as {
      ticket: { status: string };
      needsAttentionCount: number;
    };
    assert.equal(accepted.ticket.status, 'done');
    assert.equal(accepted.needsAttentionCount, 0);

    // 5. Cancel & Restore
    const cancelRes = await fetch(`${baseUrl}/api/tickets/${createdBody.ticket.id}/cancel`, {
      method: 'POST',
      headers,
    });
    assert.equal(cancelRes.status, 200);
    const restoreRes = await fetch(`${baseUrl}/api/tickets/${createdBody.ticket.id}/restore`, {
      method: 'POST',
      headers,
    });
    assert.equal(restoreRes.status, 200);
    const restored = (await restoreRes.json()) as { ticket: { status: string } };
    assert.equal(restored.ticket.status, 'backlog');
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
