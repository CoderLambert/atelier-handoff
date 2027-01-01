/**
 * @file 管理单轮运行的转录顺位、工具公告与通知。
 * @implementation 按 80ms 或 64 KiB 阈值批量保存 SDK 转录与澄清、协调工具顺位，并在终态保存首条 Telegram 输入独占的公开正文。
 * @updated 2027-01-01T13:11:00+08:00
 */
import type {
  SDKAssistantMessage,
  SDKPartialAssistantMessage,
  SDKResultMessage,
} from '@anthropic-ai/claude-agent-sdk';
import {
  finalizeRunTranscript,
  type RunTranscript as TranscriptState,
  type TranscriptNotice,
} from '#shared/sessions/ordered-transcript.js';
import { now, type Message, type Run, type ToolCall } from '#shared/types.js';
import type { Store } from '#server/store.js';
import { RunTranscript } from './transcript.js';

type ToolOrders = Pick<ToolCall, 'transcriptOrder' | 'transcriptHookOrder'>;
type NoticePosition = Pick<TranscriptNotice, 'order' | 'at'>;
type FlushTimer = ReturnType<typeof setInterval>;
type SdkInputStamp = Pick<SDKAssistantMessage, 'user_message_uuid' | 'user_message_uuids'>;
type ReplyResult = SdkInputStamp &
  Pick<SDKResultMessage, 'subtype' | 'is_error'> & { result?: string };

// The desktop transcript intentionally falls back to the last acknowledged input. External
// delivery needs stricter evidence but still uses the same SDK block assembly and deduplication.
class TelegramReplyCapture {
  private readonly transcript = new RunTranscript();
  private readonly owners = new Map<string, 'initial' | 'other' | 'unknown'>();
  private hasLiveInput = false;
  private initialContext = false;
  private streamId?: string;

  constructor(private readonly inputMessageId: string) {}

  insert(): void {
    this.hasLiveInput = true;
  }

  private exclusiveInput(frame: SdkInputStamp): boolean | undefined {
    const { user_message_uuid: id, user_message_uuids: ids } = frame;
    if (id !== undefined && id !== this.inputMessageId) return false;
    if (ids !== undefined) return ids.length === 1 && ids[0] === this.inputMessageId;
    return id !== undefined ? true : undefined;
  }

  private observe(id: string, frame: SdkInputStamp): string {
    const key = `reply:${id}`;
    const soleInput = this.exclusiveInput(frame);
    if (soleInput !== undefined) this.initialContext = soleInput;
    if (soleInput === false) this.owners.set(key, 'other');
    else if (soleInput === true && this.owners.get(key) !== 'other')
      this.owners.set(key, 'initial');
    else if (!this.owners.has(key))
      // The SDK stamps the first frame, not every tool continuation. Before another
      // input is dispatched that same context is safe; afterwards require a message stamp.
      this.owners.set(key, !this.hasLiveInput && this.initialContext ? 'initial' : 'unknown');
    return key;
  }

  acceptStream(frame: SDKPartialAssistantMessage, toolId: (id: string) => string): void {
    if (frame.event.type === 'message_start') this.streamId = frame.event.message.id;
    if (this.streamId !== undefined)
      this.transcript.acceptStream(frame, this.observe(this.streamId, frame), toolId);
    else if (this.exclusiveInput(frame) === false) this.initialContext = false;
    if (frame.event.type === 'message_stop') this.streamId = undefined;
  }

  acceptAssistant(frame: SDKAssistantMessage, toolId: (id: string) => string): void {
    const owner = this.observe(frame.message.id, frame);
    this.transcript.acceptAssistant(frame, owner, toolId);
  }

  recordQuestion(assistantId: string, text: string): void {
    // The acceptance hook verifies the SDK prompt and only the original input can be current
    // before the first insertion. Leave later questions in the desktop transcript only.
    if (this.hasLiveInput) return;
    const owner = `question:${assistantId}`;
    this.owners.set(owner, 'initial');
    this.transcript.fallback(owner, text);
  }

  finish(result: ReplyResult | undefined): Run['telegramReply'] {
    const changes = this.transcript.takeChanges();
    const parts = changes.flatMap(({ id, text, transcriptParts }) =>
      this.owners.get(id) === 'initial'
        ? (transcriptParts ?? [])
            .filter((part) => part.kind !== 'thinking')
            .map(({ order, start, end }) => ({
              order,
              text: text.slice(start, end),
              model: id.startsWith('reply:'),
            }))
        : [],
    );
    const resultOwned =
      result &&
      this.exclusiveInput(result) === true &&
      (!this.hasLiveInput || result.user_message_uuids !== undefined);
    const uncertain = changes.some(({ id, text }) => text && this.owners.get(id) === 'unknown');
    if (!parts.length && (!resultOwned || uncertain)) return undefined;
    const text = parts.sort((a, b) => a.order - b.order).map((part) => part.text);
    if (
      !uncertain &&
      !parts.some((part) => part.model) &&
      resultOwned &&
      result.subtype === 'success' &&
      !result.is_error &&
      result.result &&
      !text.includes(result.result)
    )
      text.push(result.result);
    return { inputMessageId: this.inputMessageId, text: text.join('\n\n') };
  }
}

export interface RunTranscriptLedgerHost {
  transaction(write: () => void): void;
  saveTranscript(state: TranscriptState): void;
  updateMessage(
    id: string,
    changes: Partial<Pick<Message, 'text' | 'transcriptParts' | 'transcriptOrder'>>,
  ): void;
  insertTool(tool: ToolCall): void;
  updateToolPosition(id: string, position: ToolOrders): void;
  emitMessageDelta(id: string): void;
  emitToolAnnounced(id: string, name: string): void;
  now(): string;
}

interface LedgerOptions {
  captureTelegramReply?: boolean;
  flushIntervalMs?: number;
  setInterval?: (flush: () => void, intervalMs: number) => FlushTimer;
  clearInterval?: (timer: FlushTimer) => void;
}

export class RunTranscriptLedger {
  private readonly transcript = new RunTranscript();
  private readonly transcriptNotices: TranscriptNotice[] = [];
  private readonly recordedNotices = new Set<string>();
  private readonly pendingDenials = new Map<
    string,
    Extract<TranscriptNotice, { kind: 'tool_blocked' }>
  >();
  private readonly seenTools = new Set<string>();
  private readonly unpositionedTools = new Map<string, number>();
  private pendingStreamBytes = 0;
  private flushTimer?: FlushTimer;
  private disposed = false;
  private telegramReply?: TelegramReplyCapture;

  constructor(
    private readonly host: RunTranscriptLedgerHost,
    private readonly options: LedgerOptions = {},
  ) {}

  initialize(promptMessageId: string | undefined, createAssistant: () => string): string {
    if (this.options.captureTelegramReply && promptMessageId)
      this.telegramReply = new TelegramReplyCapture(promptMessageId);
    const initialOrder = this.transcript.nextOrder();
    this.host.transaction(() => {
      this.saveTranscript();
      if (promptMessageId)
        this.host.updateMessage(promptMessageId, { transcriptOrder: initialOrder });
    });
    const assistantId = createAssistant();
    this.transcript.associateInput(promptMessageId, assistantId);
    return assistantId;
  }

  startFlushing(): void {
    if (this.disposed || this.flushTimer !== undefined) return;
    const schedule = this.options.setInterval ?? setInterval;
    this.flushTimer = schedule(() => this.flush(), this.options.flushIntervalMs ?? 80);
    if (!this.options.setInterval && typeof this.flushTimer.unref === 'function') {
      this.flushTimer.unref();
    }
  }

  flush(): void {
    this.pendingStreamBytes = 0;
    const changes = this.transcript.takeChanges();
    const toolPreviews = this.transcript.takeToolInputPreviews();
    if (!changes.length && !toolPreviews.length) return;
    this.host.transaction(() => {
      for (const { id, text, transcriptParts } of changes) {
        this.host.updateMessage(id, { text, transcriptParts });
        this.host.emitMessageDelta(id);
      }
      let transcriptDirty = false;
      for (const { id, inputPreview } of toolPreviews) {
        const index = this.toolNoticeIndex(id);
        const existing = index !== -1 ? this.transcriptNotices[index] : undefined;
        if (existing?.kind === 'tool_preparing' && existing.inputPreview !== inputPreview) {
          this.transcriptNotices[index] = { ...existing, inputPreview };
          transcriptDirty = true;
        }
      }
      if (transcriptDirty) this.saveTranscript();
    });
  }

  recordUserInput(messageId: string, persistInput: (order: number) => string): string {
    this.flush();
    this.telegramReply?.insert();
    const assistantId = persistInput(this.transcript.nextOrder());
    this.transcript.associateInput(messageId, assistantId);
    return assistantId;
  }

  acknowledgeInput(messageId: string): void {
    this.transcript.acknowledgeInput(messageId);
  }

  acceptStream(
    message: SDKPartialAssistantMessage,
    assistantId: string,
    appToolId: (id: string) => string,
  ): void {
    this.transcript.acceptStream(message, assistantId, appToolId);
    this.telegramReply?.acceptStream(message, appToolId);
    this.publishToolPositions();
    const { event } = message;
    if (event.type === 'content_block_delta') {
      const { delta } = event;
      if (delta.type === 'text_delta') this.pendingStreamBytes += Buffer.byteLength(delta.text);
      if (delta.type === 'thinking_delta')
        this.pendingStreamBytes += Buffer.byteLength(delta.thinking);
      if (delta.type === 'input_json_delta')
        this.pendingStreamBytes += Buffer.byteLength(delta.partial_json);
      if (this.pendingStreamBytes >= 64 * 1024) this.flush();
    }
  }

  acceptAssistant(
    message: SDKAssistantMessage,
    assistantId: string,
    appToolId: (id: string) => string,
  ): string {
    const owner = this.transcript.acceptAssistant(message, assistantId, appToolId);
    this.telegramReply?.acceptAssistant(message, appToolId);
    this.publishToolPositions();
    return owner;
  }

  fallback(assistantId: string, result: string): void {
    this.transcript.fallback(assistantId, result);
  }

  recordQuestion(assistantId: string, question: string): void {
    this.fallback(assistantId, question);
    this.telegramReply?.recordQuestion(assistantId, question);
    this.flush();
  }

  recordNotice(key: string, buildNotice: (position: NoticePosition) => TranscriptNotice): void {
    // Reserve the observation's order even when its notice is a duplicate.
    const position = { order: this.transcript.nextOrder(), at: this.host.now() };
    if (this.recordedNotices.has(key)) return;
    const notice = buildNotice(position);
    this.flush();
    this.recordedNotices.add(key);
    this.transcriptNotices.push(notice);
    this.saveTranscript();
  }

  recordBlockedTool(id: string, name: string): void {
    if (this.seenTools.has(id) || this.pendingDenials.has(id)) return;
    if (this.transcriptNotices[this.toolNoticeIndex(id)]?.kind === 'tool_blocked') return;
    const at = this.host.now();
    const position = this.toolPosition(id);
    if (!position) {
      this.pendingDenials.set(id, {
        kind: 'tool_blocked',
        toolCallId: id,
        toolName: name,
        order: this.transcript.nextOrder(),
        at,
      });
    } else {
      this.placeToolNotice(id, name, position.order, at, 'tool_blocked');
    }
    this.saveTranscript();
  }

  toolPosition(id: string) {
    return this.transcript.toolPosition(id);
  }

  hasSeenTool(id: string): boolean {
    return this.seenTools.has(id);
  }

  createTool(id: string, topLevel: boolean, buildTool: (orders: ToolOrders) => ToolCall): ToolCall {
    const value = buildTool(topLevel ? this.assignToolOrder(id) : {});
    const noticeIndex = this.toolNoticeIndex(id);
    this.host.transaction(() => {
      this.host.insertTool(value);
      const removedDenial = this.pendingDenials.delete(id);
      if (noticeIndex !== -1) this.transcriptNotices.splice(noticeIndex, 1);
      if (noticeIndex !== -1 || removedDenial) this.saveTranscript();
    });
    this.seenTools.add(id);
    return value;
  }

  // Stop periodic writes and persist the last batch before the runner closes the SDK.
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.flushTimer !== undefined) {
      const cancel = this.options.clearInterval ?? clearInterval;
      cancel(this.flushTimer);
      this.flushTimer = undefined;
    }
    this.flush();
  }

  // The caller includes position updates and the returned snapshot in its finishing transaction.
  finalize(): TranscriptState {
    this.dispose();
    // A hook whose native frame was lost still has its actual observed position.
    for (const [id, order] of this.unpositionedTools) {
      this.host.updateToolPosition(id, { transcriptOrder: order, transcriptHookOrder: undefined });
    }
    return finalizeRunTranscript(this.state());
  }

  finalizeRun(result: ReplyResult | undefined): Pick<Run, 'transcript' | 'telegramReply'> {
    return { transcript: this.finalize(), telegramReply: this.telegramReply?.finish(result) };
  }

  private assignToolOrder(id: string): ToolOrders {
    const position = this.toolPosition(id);
    if (position) return { transcriptOrder: position.order };
    const hookOrder = this.transcript.nextOrder();
    this.unpositionedTools.set(id, hookOrder);
    return { transcriptHookOrder: hookOrder };
  }

  private state(): TranscriptState {
    return {
      version: 1,
      notices: this.transcriptNotices,
      pendingDenials: this.pendingDenials.size ? [...this.pendingDenials.values()] : undefined,
    };
  }

  private saveTranscript(): void {
    this.host.saveTranscript(this.state());
  }

  private toolNoticeIndex(id: string): number {
    return this.transcriptNotices.findIndex(
      (notice) => 'toolCallId' in notice && notice.toolCallId === id,
    );
  }

  private placeToolNotice(
    id: string,
    name: string,
    order: number,
    at: string,
    kind: 'tool_preparing' | 'tool_blocked',
  ): void {
    const notice = { kind, order, at, toolCallId: id, toolName: name };
    const index = this.toolNoticeIndex(id);
    if (index === -1) this.transcriptNotices.push(notice);
    else this.transcriptNotices[index] = notice;
  }

  private publishToolPositions(): void {
    const observed = this.transcript.takeObservedTools();
    if (!observed.length) return;
    this.flush();
    this.host.transaction(() => {
      for (const { id, name, order, at } of observed) {
        if (this.unpositionedTools.delete(id)) {
          this.host.updateToolPosition(id, {
            transcriptOrder: order,
            transcriptHookOrder: undefined,
          });
        } else {
          const blocked = this.pendingDenials.get(id);
          this.pendingDenials.delete(id);
          this.placeToolNotice(
            id,
            name,
            order,
            blocked?.at ?? at,
            blocked ? 'tool_blocked' : 'tool_preparing',
          );
        }
        this.host.emitToolAnnounced(id, name);
      }
      this.saveTranscript();
    });
  }
}

export function createStoredTranscriptLedger(store: Store, run: Run) {
  return new RunTranscriptLedger(
    {
      transaction: (write) => store.transaction(write),
      saveTranscript: (transcript) => store.update('runs', run.id, { transcript }),
      updateMessage: (id, changes) => store.update('messages', id, changes),
      insertTool: (value) => store.put('tools', value),
      updateToolPosition: (id, position) => store.update('tools', id, position),
      emitMessageDelta: (id) =>
        store.event(run.id, run.sessionId, 'message.delta', { messageId: id }),
      emitToolAnnounced: (id, name) =>
        store.event(run.id, run.sessionId, 'tool.announced', { toolCallId: id, tool: name }),
      now,
    },
    { captureTelegramReply: Boolean(run.channelRouteRevision) },
  );
}
