/**
 * @file 桥接外部消息通道与现有 Atelier Agent Harness。
 * @implementation 按聊天串行派发运行并节流分片输出，开始及逐片发送前复核路由，配对仍有效时提示路由变更。
 * @updated 2026-11-29T03:00:49+08:00
 */
import {
  splitTelegramMessage,
  TELEGRAM_STREAM_CHUNK_LENGTH,
  type ChannelId,
  type ChannelSessionMapping,
} from '../../shared/channels.js';
import type { RunEvent } from '../../shared/types.js';
import type { TelegramMobileApprovals } from './mobile-approvals.mjs';
import { describeChannelError, type ChannelSessionTranslation } from './runtime-error.mjs';
import type { ChannelAdapter, InboundMessage } from './types.mjs';

export const STREAM_EDIT_THROTTLE_MS = 1200;
export const THINKING_PLACEHOLDER = '思考中...';

export interface HarnessBridgeClient {
  startSessionMessage(
    mapping: ChannelSessionMapping,
    text: string,
    privateChat: boolean,
  ): Promise<{ runId: string }>;
  isChannelRouteCurrent(mapping: ChannelSessionMapping): Promise<boolean>;
  isChannelBindingCurrent(mapping: ChannelSessionMapping, bindingId: string): Promise<boolean>;
  stopRun(runId: string): Promise<void>;
  getAssistantText(sessionId: string, runId: string): Promise<string>;
  subscribeEvents(onEvent: (event: RunEvent) => void): () => void;
}

interface ActiveRunEntry {
  runId: string;
  aborted: boolean;
}

function chatKey(channel: ChannelId, chatId: string): string {
  return `${channel}:${chatId}`;
}

export class HarnessBridge {
  private readonly queues = new Map<string, Promise<void>>();
  private readonly activeRuns = new Map<string, ActiveRunEntry>();

  constructor(
    private readonly client: HarnessBridgeClient,
    private readonly translate: ChannelSessionTranslation,
    private readonly throttleMs: number = STREAM_EDIT_THROTTLE_MS,
    private readonly chunkLength: number = TELEGRAM_STREAM_CHUNK_LENGTH,
    private readonly mobileApprovals?: TelegramMobileApprovals,
  ) {}

  isRunActive(channel: ChannelId, chatId: string): boolean {
    return this.activeRuns.has(chatKey(channel, chatId));
  }

  async stopActiveRun(channel: ChannelId, chatId: string): Promise<boolean> {
    const entry = this.activeRuns.get(chatKey(channel, chatId));
    if (!entry) return false;
    entry.aborted = true;
    await this.client.stopRun(entry.runId);
    return true;
  }

  enqueue(
    message: InboundMessage,
    mapping: ChannelSessionMapping,
    adapter: ChannelAdapter,
    bindingId: string,
  ): Promise<void> {
    const key = chatKey(message.channel, message.chatId);
    const previous = this.queues.get(key) ?? Promise.resolve();
    const task = previous
      .catch(() => {})
      .then(() => this.executeTurn(message, mapping, adapter, bindingId));
    const tracked = task.finally(() => {
      if (this.queues.get(key) === tracked) {
        this.queues.delete(key);
      }
    });
    this.queues.set(key, tracked);
    return tracked;
  }

  private async executeTurn(
    message: InboundMessage,
    mapping: ChannelSessionMapping,
    adapter: ChannelAdapter,
    bindingId: string,
  ): Promise<void> {
    const key = chatKey(message.channel, message.chatId);
    if (!(await this.client.isChannelRouteCurrent(mapping))) return;
    const sentMessageIds: string[] = [];
    const lastRenderedChunks: string[] = [];

    const placeholder = await adapter.send(message.chatId, THINKING_PLACEHOLDER);
    sentMessageIds.push(placeholder.messageId);
    lastRenderedChunks.push(THINKING_PLACEHOLDER);

    let placeholderClosed = false;
    const canDeliver = async () => {
      if (await this.client.isChannelRouteCurrent(mapping)) return true;
      if (!placeholderClosed && lastRenderedChunks[0] === THINKING_PLACEHOLDER) {
        placeholderClosed = true;
        if (await this.client.isChannelBindingCurrent(mapping, bindingId))
          await adapter.edit(
            message.chatId,
            placeholder.messageId,
            this.translate('host.channels.sessionChanged'),
          );
      }
      return false;
    };
    const renderText = async (fullText: string): Promise<void> => {
      const normalized = fullText.trim() || THINKING_PLACEHOLDER;
      const chunks = splitTelegramMessage(normalized, this.chunkLength);
      for (let i = 0; i < chunks.length; i += 1) {
        if (!(await canDeliver())) return;
        const chunk = chunks[i] ?? '';
        if (i < sentMessageIds.length) {
          if (lastRenderedChunks[i] !== chunk) {
            await adapter.edit(message.chatId, sentMessageIds[i]!, chunk);
            lastRenderedChunks[i] = chunk;
          }
        } else {
          const sent = await adapter.send(message.chatId, chunk);
          sentMessageIds.push(sent.messageId);
          lastRenderedChunks.push(chunk);
        }
      }
    };

    let runId: string;
    let unsubscribe: (() => void) | undefined;
    let throttleTimer: ReturnType<typeof setTimeout> | undefined;
    let flushing = false;
    let dirty = false;
    let finished = false;
    let finishStatus = 'completed';
    let finishReason: string | undefined;

    let resolveDone!: () => void;
    const donePromise = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });

    const flushProgress = async () => {
      if (flushing || finished) return;
      flushing = true;
      dirty = false;
      try {
        const latest = await this.client.getAssistantText(mapping.atelierSessionId, runId);
        if (latest.trim()) {
          await renderText(latest);
        }
      } catch (error) {
        console.warn('[channels] Failed to refresh streaming output:', error);
      } finally {
        flushing = false;
        if (dirty && !finished) {
          scheduleThrottle();
        }
      }
    };

    const scheduleThrottle = () => {
      dirty = true;
      if (throttleTimer || finished) return;
      throttleTimer = setTimeout(() => {
        throttleTimer = undefined;
        void flushProgress();
      }, this.throttleMs);
    };

    try {
      if (!(await canDeliver())) return;
      // Subscribe before starting the run so fast completions are never missed.
      let targetRunId: string | undefined;
      const bufferedEvents: RunEvent[] = [];
      const offeredApprovals = new Set<string>();

      const handleEvent = (event: RunEvent) => {
        if (!targetRunId) {
          bufferedEvents.push(event);
          return;
        }
        if (event.runId !== targetRunId) return;
        if (event.type === 'message.delta') {
          scheduleThrottle();
        } else if (event.type === 'permission.requested') {
          const permissionId = event.payload?.permissionId;
          if (typeof permissionId === 'string' && !offeredApprovals.has(permissionId)) {
            offeredApprovals.add(permissionId);
            void this.mobileApprovals
              ?.show(message, mapping, bindingId, targetRunId, permissionId, adapter)
              .catch(() =>
                console.warn('[channels] Could not send a pending approval to Telegram.'),
              );
          }
        } else if (event.type === 'run.finished') {
          finished = true;
          finishStatus =
            typeof event.payload?.status === 'string' ? event.payload.status : 'completed';
          finishReason =
            typeof event.payload?.reason === 'string' ? event.payload.reason : undefined;
          if (throttleTimer) {
            clearTimeout(throttleTimer);
            throttleTimer = undefined;
          }
          resolveDone();
        }
      };

      unsubscribe = this.client.subscribeEvents(handleEvent);
      const started = await this.client.startSessionMessage(
        mapping,
        message.text,
        message.privateChat ?? false,
      );
      runId = started.runId;
      targetRunId = runId;
      this.activeRuns.set(key, { runId, aborted: false });

      for (const buffered of bufferedEvents.splice(0)) {
        handleEvent(buffered);
      }

      await donePromise;

      const entry = this.activeRuns.get(key);
      const finalText = await this.client
        .getAssistantText(mapping.atelierSessionId, runId)
        .catch(() => '');

      if (finalText.trim()) {
        const suffix =
          entry?.aborted || finishStatus === 'canceled'
            ? '\n\n⏹️（已中止）'
            : finishStatus === 'failed' && finishReason
              ? `\n\n⚠️ 执行失败：${finishReason}`
              : '';
        await renderText(`${finalText.trim()}${suffix}`);
      } else if (entry?.aborted || finishStatus === 'canceled') {
        await renderText('⏹️ 任务已中止。');
      } else if (finishStatus === 'failed') {
        await renderText(`⚠️ 任务执行失败：${finishReason || '请查看桌面端执行轨迹。'}`);
      } else {
        await renderText('✅ 任务已完成（无文本输出）。');
      }
    } catch (error) {
      await renderText(
        this.translate('host.channels.sessionRunFailed', {
          message: describeChannelError(error, this.translate),
        }),
      ).catch(() => {});
    } finally {
      if (throttleTimer) clearTimeout(throttleTimer);
      unsubscribe?.();
      this.activeRuns.delete(key);
    }
  }
}
