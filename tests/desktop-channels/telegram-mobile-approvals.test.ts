/**
 * @file 验证 Telegram 手机审批的展示范围、桌面发起同步投递和授权边界。
 * @implementation 使用合成命令与隔离存储检查摘要格式化、绑定身份、桌面发起审批同步与单次裁决。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createMobileApprovals,
  mobileApprovalCommand,
  mobileApprovalSummary,
} from '../../server/modules/channels/mobile-approvals.js';
import { createTelegramOutbox } from '../../server/modules/channels/telegram/outbox.js';
import { Store } from '../../server/store.js';

test('phone approval displays only complete supported literal commands', () => {
  for (const command of [
    'git switch -c feat/example',
    'git branch feat/example',
    'mkdir reports',
    'touch notes.txt',
  ])
    assert.equal(mobileApprovalCommand(command), command);
  for (const command of [
    'git switch -c feat/example\n',
    'git branch -D test',
    'mkdir ../foo',
    'mkdir $PRIVATE',
    'cat .env',
    'mkdir foo; echo password',
    'touch /tmp/foo',
    'touch .env',
    'mkdir foo//bar',
    'mkdir foo/../bar',
    'touch foo && bash script.sh',
  ])
    assert.equal(mobileApprovalCommand(command), undefined, command);
});

test('mobileApprovalSummary formats arbitrary commands, mcp tools, and file edits with bounds', () => {
  assert.equal(
    mobileApprovalSummary({
      kind: 'command',
      command: "date '+%F %T'; systemctl list-timers",
      path: null,
      reason: 'check timers',
    }),
    "date '+%F %T'; systemctl list-timers",
  );
  assert.equal(
    mobileApprovalSummary({
      kind: 'mcp',
      command: 'create_scheduled_task [script]: 半小时后关机\nsystemctl poweroff',
      path: null,
      reason: '需要确认',
    }),
    'create_scheduled_task [script]: 半小时后关机\nsystemctl poweroff',
  );
  assert.equal(
    mobileApprovalSummary({
      kind: 'edit',
      command: null,
      path: 'server/files.ts',
      reason: '放行安全子目录',
    }),
    '[edit] server/files.ts\n放行安全子目录',
  );
  const longSummary = mobileApprovalSummary({
    kind: 'command',
    command: 'a'.repeat(800),
    path: null,
    reason: '',
  });
  assert.equal(longSummary.length, 500);
  assert.ok(longSummary.endsWith('…'));
});

test('desktop-initiated run approvals in a Telegram-bound session are offered, previewed, and decided', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-mobile-approvals-'));
  const store = new Store(join(dir, 'atelier.sqlite'));
  try {
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 300_000).toISOString();
    const projectId = randomUUID();
    const sessionId = randomUUID();
    const runId = randomUUID();
    const toolCallId = randomUUID();
    const permissionId = randomUUID();
    const bindingId = randomUUID();
    const routeRevision = randomUUID();
    const chatId = '123456789';
    const identity = { botId: '987654321', generation: randomUUID() };

    store.put('projects', {
      id: projectId,
      name: 'atelier-handoff',
      path: dir,
      branch: 'main',
      available: true,
      createdAt: now,
    });
    store.put('sessions', {
      id: sessionId,
      projectId,
      title: 'Desktop session bound to Telegram',
      status: 'active',
      sdkSessionId: null,
      createdAt: now,
      updatedAt: now,
      draft: { text: '', contextPaths: [], attachmentIds: [], mode: 'edit' },
    });
    store.projectSessionRefs.attach(projectId, sessionId, now);
    store.put('runs', {
      id: runId,
      sessionId,
      projectId,
      prompt: '设置一个定时任务 只执行一次 半小时后关机',
      status: 'awaiting_permission',
      mode: 'edit',
      executor: 'project-v1',
      createdAt: now,
      startedAt: now,
      endedAt: null,
      reason: null,
      error: null,
      retryOf: null,
      contextPaths: [],
      attachmentIds: [],
      plan: [],
      usage: null,
      config: store.config(),
    });
    store.put('tools', {
      id: toolCallId,
      runId,
      sessionId,
      name: 'mcp__atelier__run_command',
      inputSummary: "date '+%F %T'; systemctl list-timers",
      status: 'awaiting_permission',
      output: '',
      startedAt: now,
      endedAt: null,
    });
    store.put('permissions', {
      id: permissionId,
      runId,
      sessionId,
      toolCallId,
      kind: 'command',
      path: null,
      command: "date '+%F %T'; systemctl list-timers",
      before: null,
      after: null,
      diff: '',
      baseFingerprint: null,
      version: randomUUID(),
      status: 'pending',
      createdAt: now,
      expiresAt,
      reason: '核对时间与关机计划',
    });

    store.channels.upsertBinding({
      id: bindingId,
      channel: 'telegram',
      chatId,
      label: 'Owner',
      username: 'owner',
      createdAt: now,
    });
    store.channels.upsertSession({
      channel: 'telegram',
      chatId,
      targetKind: 'project',
      projectId,
      atelierSessionId: sessionId,
      workspacePath: dir,
      routeRevision,
      assistantSessionId: null,
      executionMode: 'edit',
      updatedAt: now,
    });

    const decisions: Array<{ id: string; decision: string; version: string }> = [];
    const approvals = createMobileApprovals(store, {
      decide: async (id, decision, version, options) => {
        options?.authorize?.();
        decisions.push({ id, decision, version });
        return store.get('permissions', id);
      },
    });
    const outbox = createTelegramOutbox(store, () => {});

    // Disabled by default: offers a desktop-only reminder instead of staying silent.
    const disabledOffers = outbox.listApprovals(identity);
    assert.equal(disabledOffers.length, 1);
    assert.deepEqual(
      approvals.preview({
        channel: 'telegram',
        chatId,
        bindingId,
        routeRevision,
        runId,
        permissionId,
      }),
      { kind: 'desktop' },
    );

    // Enable mobile approval on the private binding.
    approvals.setEnabled({ channel: 'telegram', chatId, bindingId }, true);

    const offers = outbox.listApprovals(identity);
    assert.equal(offers.length, 1);
    const offer = offers[0]!;
    assert.equal(offer.chatId, chatId);
    assert.equal(offer.permissionId, permissionId);
    assert.equal(offer.sourceId, routeRevision);

    // Claiming once succeeds and prevents duplicate delivery.
    assert.equal(outbox.claimApproval(identity, offer.sourceId, offer.permissionId), true);
    assert.equal(outbox.claimApproval(identity, offer.sourceId, offer.permissionId), false);
    assert.deepEqual(outbox.listApprovals(identity), []);

    // Preview returns a mobile card with signed token for the arbitrary command.
    const preview = approvals.preview({
      channel: 'telegram',
      chatId,
      bindingId,
      routeRevision,
      runId,
      permissionId,
    });
    assert.ok(preview && preview.kind === 'mobile');
    assert.equal(preview.project, 'atelier-handoff');
    assert.equal(preview.command, "date '+%F %T'; systemctl list-timers");

    // Deciding from Telegram delegates to local PermissionService.
    await approvals.decide({
      channel: 'telegram',
      chatId,
      bindingId,
      token: preview.token,
      decision: 'allow',
    });
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0]!.id, permissionId);
    assert.equal(decisions[0]!.decision, 'allow');

    // Disabling mobile approval invalidates the token.
    approvals.setEnabled({ channel: 'telegram', chatId, bindingId }, false);
    await assert.rejects(
      approvals.decide({
        channel: 'telegram',
        chatId,
        bindingId,
        token: preview.token,
        decision: 'allow',
      }),
      { code: 'CHANNEL_APPROVAL_STALE' },
    );
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
