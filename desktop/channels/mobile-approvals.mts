/**
 * @file 将项目运行的待审批事件投递到发起任务的 Telegram 私聊。
 * @implementation 转发脱敏卡片并将按钮裁决提交给运行时，身份和请求版本由原有路由与审批服务校验。
 * @updated 2026-11-29T04:48:00+08:00
 */
import type { ChannelSessionMapping } from '../../shared/channels.js';
import { ChannelRuntimeError, type ChannelSessionTranslation } from './runtime-error.mjs';
import type { ChannelServerClient } from './server-client.mjs';
import type { ChannelAdapter, InboundMessage } from './types.mjs';

export class TelegramMobileApprovals {
  constructor(
    private readonly client: Pick<
      ChannelServerClient,
      'setMobileApproval' | 'getMobileApproval' | 'decideMobileApproval'
    >,
    private readonly t: ChannelSessionTranslation,
  ) {}

  setEnabled(input: Parameters<ChannelServerClient['setMobileApproval']>[0]) {
    return this.client.setMobileApproval(input);
  }

  async show(
    message: InboundMessage,
    mapping: ChannelSessionMapping,
    bindingId: string,
    runId: string,
    permissionId: string,
    adapter: ChannelAdapter,
  ) {
    if (!message.privateChat || message.chatId !== message.senderId || !adapter.sendApproval)
      return;
    const { channel, chatId, routeRevision } = mapping;
    const preview = await this.client.getMobileApproval({
      channel,
      chatId,
      bindingId,
      routeRevision,
      runId,
      permissionId,
    });
    if (!preview) return;
    if (preview.kind === 'desktop') {
      await adapter.send(chatId, this.t('host.channels.sessionApprovalDesktop'));
      return;
    }
    await adapter.sendApproval(
      chatId,
      this.t('host.channels.sessionApprovalCard', {
        project: preview.project,
        command: preview.command,
      }),
      preview.token,
      {
        allow: this.t('host.channels.sessionApprovalAllow'),
        deny: this.t('host.channels.sessionApprovalDeny'),
      },
    );
  }

  async decide(message: InboundMessage, bindingId: string, adapter: ChannelAdapter) {
    if (!message.privateChat || message.chatId !== message.senderId || !message.approvalAction)
      return;
    const { channel, chatId, messageId, approvalAction } = message;
    let reply: string;
    try {
      await this.client.decideMobileApproval({ channel, chatId, bindingId, ...approvalAction });
      reply = this.t(
        approvalAction.decision === 'allow'
          ? 'host.channels.sessionApprovalAllowed'
          : 'host.channels.sessionApprovalDenied',
      );
    } catch (error) {
      if (
        !(error instanceof ChannelRuntimeError) ||
        ![
          'CHANNEL_APPROVAL_STALE',
          'PERMISSION_CHANGED',
          'PERMISSION_EXPIRED',
          'RUN_STOPPED',
          'OPERATION_CHANGED',
          'NOT_FOUND',
        ].some((code) => code === error.code)
      ) {
        await adapter.send(chatId, this.t('host.channels.sessionApprovalRetry'));
        return;
      }
      reply = this.t('host.channels.sessionApprovalStale');
    }
    if (adapter.editApproval) {
      try {
        await adapter.editApproval(chatId, messageId, reply);
        return;
      } catch {
        // The message may have been deleted after the decision was recorded.
      }
    }
    await adapter.send(chatId, reply);
  }
}
