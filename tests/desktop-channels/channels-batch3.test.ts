/**
 * @file 验证通道错误本地化及定时任务推送。
 * @implementation 用内存凭证、隔离配置和消息替身核对定时推送开关及接收人。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type {
  ChannelBinding,
  ChannelId,
  ChannelStatus,
  ChannelTestResult,
} from '../../shared/channels/channels.js';
import { ChannelManager } from '../../desktop/channels/channel-manager.mjs';
import { ChannelConfigStore } from '../../desktop/channels/config-store.mjs';
import { PairingGuard, type PairingBindingStore } from '../../desktop/channels/pairing-guard.mjs';
import { ChannelSecretStore } from '../../desktop/channels/secret-store.mjs';
import { memoryCredentials, unexpectedLegacyRead } from '../fixtures/channel-credential-fixture.js';
import {
  ChannelRuntimeError,
  describeChannelError,
} from '../../desktop/channels/runtime-error.mjs';
import { desktopI18n, desktopT } from '../../desktop/host/i18n.mjs';
import type {
  ChannelAdapter,
  ChannelStatusListener,
  InboundMessageHandler,
} from '../../desktop/channels/types.mjs';

class MockTelegramAdapter implements ChannelAdapter {
  readonly id: ChannelId = 'telegram';
  private status: ChannelStatus = {
    channel: 'telegram',
    state: 'connected',
    botUsername: '@atelier_test_bot',
    error: null,
    updatedAt: new Date().toISOString(),
  };
  private messageHandlers = new Set<InboundMessageHandler>();
  private statusListeners = new Set<ChannelStatusListener>();
  readonly sent: { chatId: string; messageId: string; text: string }[] = [];
  readonly edits: { chatId: string; messageId: string; text: string }[] = [];

  async start(): Promise<void> {
    this.status = { ...this.status, state: 'connected' };
  }
  async stop(): Promise<void> {
    this.status = { ...this.status, state: 'disconnected' };
  }
  async testConnection(): Promise<ChannelTestResult> {
    return { ok: true, botUsername: '@atelier_test_bot', error: null };
  }
  async send(chatId: string, text: string) {
    const messageId = `m-${this.sent.length + 1}`;
    this.sent.push({ chatId, messageId, text });
    return { messageId };
  }
  async edit(chatId: string, messageId: string, text: string) {
    this.edits.push({ chatId, messageId, text });
  }
  onMessage(handler: InboundMessageHandler) {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }
  onStatusChange(listener: ChannelStatusListener) {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }
  getStatus(): ChannelStatus {
    return this.status;
  }
}

test('English Telegram route failures use the typed runtime error code', async () => {
  await desktopI18n.changeLanguage('en');
  try {
    assert.match(
      describeChannelError(
        new ChannelRuntimeError('关联已归档。', 'CHANNEL_SESSION_UNAVAILABLE'),
        desktopT,
      ),
      /linked conversation or project is unavailable/,
    );
  } finally {
    await desktopI18n.changeLanguage('zh-CN');
  }
});

test('ChannelManager.broadcastToBound delivers scheduled task results only when enabled', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-ch-b3-'));
  try {
    const bindings: ChannelBinding[] = [
      {
        id: 'b1',
        channel: 'telegram',
        chatId: '101',
        label: 'Alice',
        username: 'alice',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'b2',
        channel: 'telegram',
        chatId: '202',
        label: 'Bob',
        username: 'bob',
        createdAt: new Date().toISOString(),
      },
    ];
    const bindingStore: PairingBindingStore = {
      async listBindings() {
        return bindings;
      },
      async upsertBinding(input) {
        return { ...input, createdAt: new Date().toISOString() };
      },
      async deleteBinding() {
        return true;
      },
    };

    const guard = new PairingGuard(bindingStore);
    const manager = new ChannelManager(
      new ChannelSecretStore(dir, memoryCredentials(), unexpectedLegacyRead),
      new ChannelConfigStore(dir),
      { pairingGuard: guard },
    );
    const adapter = new MockTelegramAdapter();
    manager.registerAdapter(adapter);
    await manager.saveConfig({
      channel: 'telegram',
      token: '123456:SECRET_TOKEN',
      enabled: true,
      pushScheduleResults: false,
    });

    // Scheduled push switch is OFF -> skipped
    const skipped = await manager.broadcastScheduleResult('telegram', '⏰ 每日同步完成');
    assert.equal(skipped.delivered, 0);
    assert.equal(adapter.sent.length, 0);

    // Direct broadcastToBound works for all bound chats
    const direct = await manager.broadcastToBound('telegram', '直接广播消息');
    assert.equal(direct.delivered, 2);
    assert.equal(adapter.sent.length, 2);

    // Enable pushScheduleResults -> scheduled result delivered to both bound chats
    await manager.saveConfig({ channel: 'telegram', pushScheduleResults: true });
    const pushed = await manager.broadcastScheduleResult('telegram', '⏰ 每日同步完成');
    assert.equal(pushed.delivered, 2);
    assert.equal(adapter.sent.length, 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
