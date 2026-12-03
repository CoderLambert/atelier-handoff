/**
 * @file 桌面端通道模块访问本地 Atelier Server HTTP API 与 SSE 事件流的客户端。
 * @implementation 携带配对头与 CSRF 令牌，提供通道会话、运行、Telegram 持久接收及控制边界和 SSE 订阅。
 * @updated 2026-12-02T23:47:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Draft, ReasoningEffort } from '../../shared/types.js';
import {
  channelActivitySchema,
  channelApprovalPreviewSchema,
  type ChannelApprovalDecision,
  type ChannelApprovalPreviewRequest,
  type ChannelBoundChat,
  channelBindingSchema,
  channelSessionMappingSchema,
  type ChannelBinding,
  type ChannelId,
  type ChannelSessionMapping,
  type ChannelSessionResolve,
  type ChannelSessionTarget,
} from '../../shared/channels.js';
import {
  telegramApprovalOfferSchema,
  telegramControlFinishSchema,
  telegramControlSchema,
  telegramDeliveryOfferSchema,
  type TelegramDeliveryRequest,
  type TelegramDeliveryResult,
  type TelegramEnvelope,
  type TelegramTransport,
} from '../../shared/telegram-lifecycle.js';
import { uiLocaleSchema } from '../../shared/i18n/locale.js';
import { desktopPairingHeader } from '../../shared/desktop-host.js';
import {
  scheduledTaskRunSchema,
  scheduledTaskSchema,
  telegramScheduleAlertSchema,
  type ScheduledTask,
  type ScheduledTaskRun,
  type TelegramScheduleAlert,
} from '../../shared/schedules.js';
import type { RunEvent } from '../../shared/types.js';
import { ChannelRuntimeError } from './runtime-error.mjs';

export interface RuntimeConnectionInfo {
  origin: string;
  pairing: string;
}

const bootstrapSummarySchema = z.object({
  csrfToken: z.string().min(1),
  projects: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string(),
        available: z.boolean(),
        path: z.string(),
      }),
    )
    .default([]),
  sessions: z
    .array(
      z.object({
        id: z.string().min(1),
        projectId: z.string().nullable(),
        title: z.string(),
        status: z.string(),
        updatedAt: z.string(),
      }),
    )
    .default([]),
  config: z
    .object({
      model: z.string().optional(),
    })
    .optional(),
});
const responseErrorSchema = z.object({
  error: z.object({ code: z.string().optional(), message: z.string().optional() }),
});

const sendMessageResponseSchema = z.object({
  run: z
    .object({
      id: z.string().min(1),
    })
    .optional(),
  queuedMessage: z
    .object({
      id: z.string().min(1),
    })
    .optional(),
});

const messagesListResponseSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        runId: z.string(),
        role: z.enum(['user', 'assistant']),
        text: z.string(),
      }),
    )
    .default([]),
});

export class ChannelServerClient {
  private csrfToken: string | undefined;
  private cachedOrigin: string | undefined;

  constructor(
    private readonly getConnection: () => RuntimeConnectionInfo | undefined,
    private readonly getLocale: () => unknown = () => undefined,
  ) {}

  private requireConnection(): RuntimeConnectionInfo {
    const conn = this.getConnection();
    if (!conn) throw new Error('Atelier 后端服务尚未就绪。');
    if (this.cachedOrigin !== conn.origin) {
      this.cachedOrigin = conn.origin;
      this.csrfToken = undefined;
    }
    return conn;
  }

  async fetchBootstrap(): Promise<z.infer<typeof bootstrapSummarySchema>> {
    const conn = this.requireConnection();
    const res = await fetch(new URL('/api/bootstrap', conn.origin), {
      headers: { [desktopPairingHeader]: conn.pairing },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) throw new Error(`获取 Atelier 工作区信息失败（HTTP ${res.status}）。`);
    const parsed = bootstrapSummarySchema.parse(await res.json());
    this.csrfToken = parsed.csrfToken;
    return parsed;
  }

  private async ensureCsrfToken(): Promise<string> {
    if (this.csrfToken) return this.csrfToken;
    const bootstrap = await this.fetchBootstrap();
    return bootstrap.csrfToken;
  }

  async requestJson<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    payload?: unknown,
    retryOnToken = true,
  ): Promise<T> {
    const conn = this.requireConnection();
    const headers: Record<string, string> = {
      [desktopPairingHeader]: conn.pairing,
    };
    if (method !== 'GET') {
      headers['x-atelier-token'] = await this.ensureCsrfToken();
      if (payload !== undefined) headers['content-type'] = 'application/json';
    }
    const res = await fetch(new URL(path, conn.origin), {
      method,
      headers,
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 403 && retryOnToken && method !== 'GET') {
      this.csrfToken = undefined;
      return this.requestJson<T>(method, path, payload, false);
    }
    if (!res.ok) {
      const parsed = responseErrorSchema.safeParse(await res.json().catch(() => undefined));
      const detail = parsed.success ? parsed.data.error : undefined;
      throw new ChannelRuntimeError(detail?.message ?? `HTTP ${res.status}`, detail?.code);
    }
    return (await res.json()) as T;
  }

  async connectTelegram(identity: TelegramTransport): Promise<void> {
    await this.requestJson('POST', '/api/channels/telegram/connect', identity);
  }

  async admitTelegram(identity: TelegramTransport, envelope: TelegramEnvelope) {
    return z
      .object({ paired: z.boolean(), rejected: z.boolean().optional() })
      .parse(
        await this.requestJson('POST', '/api/channels/telegram/ingress', { ...identity, envelope }),
      );
  }

  async reserveTelegramControl(
    identity: TelegramTransport,
    updateId: number,
    chatId?: string,
    hold?: boolean,
  ): Promise<boolean> {
    const input = telegramControlSchema.parse({ ...identity, updateId, chatId, hold });
    return z
      .object({ reserved: z.boolean() })
      .parse(await this.requestJson('POST', '/api/channels/telegram/control', input)).reserved;
  }

  async finishTelegramControl(
    identity: TelegramTransport,
    updateId: number,
    chatId: string,
  ): Promise<void> {
    const input = telegramControlFinishSchema.parse({ ...identity, updateId, chatId });
    await this.requestJson('POST', '/api/channels/telegram/finish-control', input);
  }

  async listTelegramScheduleAlerts(identity: TelegramTransport): Promise<TelegramScheduleAlert[]> {
    return z
      .object({ items: z.array(telegramScheduleAlertSchema) })
      .parse(await this.requestJson('POST', '/api/channels/telegram/schedule-alerts', identity))
      .items;
  }

  async ackTelegramScheduleAlert(identity: TelegramTransport, id: string): Promise<boolean> {
    return z
      .object({ acked: z.boolean() })
      .parse(
        await this.requestJson('POST', '/api/channels/telegram/ack-schedule-alert', {
          ...identity,
          id,
        }),
      ).acked;
  }

  async listSchedules(): Promise<ScheduledTask[]> {
    return z
      .object({ items: z.array(scheduledTaskSchema) })
      .parse(await this.requestJson('GET', '/api/schedules')).items;
  }

  async getSchedule(id: string): Promise<ScheduledTask> {
    return z
      .object({ task: scheduledTaskSchema })
      .parse(await this.requestJson('GET', `/api/schedules/${encodeURIComponent(id)}`)).task;
  }

  async listScheduleRuns(id: string, limit = 5): Promise<ScheduledTaskRun[]> {
    return z
      .object({ items: z.array(scheduledTaskRunSchema) })
      .parse(
        await this.requestJson(
          'GET',
          `/api/schedules/${encodeURIComponent(id)}/runs?limit=${encodeURIComponent(String(limit))}`,
        ),
      ).items;
  }

  async runScheduleNow(id: string): Promise<{ run: ScheduledTaskRun }> {
    return z
      .object({ run: scheduledTaskRunSchema })
      .parse(await this.requestJson('POST', `/api/schedules/${encodeURIComponent(id)}/run`, {}));
  }

  async updateSchedule(id: string, patch: Record<string, unknown>): Promise<ScheduledTask> {
    return z
      .object({ task: scheduledTaskSchema })
      .parse(await this.requestJson('PATCH', `/api/schedules/${encodeURIComponent(id)}`, patch))
      .task;
  }

  async listTelegramApprovals(identity: TelegramTransport) {
    return z
      .object({ items: z.array(telegramApprovalOfferSchema) })
      .parse(await this.requestJson('POST', '/api/channels/telegram/approvals', identity)).items;
  }

  async claimTelegramApproval(identity: TelegramTransport, sourceId: string, permissionId: string) {
    return z.object({ claimed: z.boolean() }).parse(
      await this.requestJson('POST', '/api/channels/telegram/claim-approval', {
        ...identity,
        sourceId,
        permissionId,
      }),
    ).claimed;
  }

  async nextTelegramDelivery(identity: TelegramTransport) {
    return z.object({ items: z.array(telegramDeliveryOfferSchema) }).parse(
      await this.requestJson('POST', '/api/channels/telegram/outbox', {
        ...identity,
        locale: uiLocaleSchema.catch('zh-CN').parse(this.getLocale()),
      }),
    ).items;
  }

  async claimTelegramDelivery(input: TelegramDeliveryRequest) {
    return z
      .object({ claimed: z.boolean() })
      .parse(await this.requestJson('POST', '/api/channels/telegram/claim', input)).claimed;
  }

  async finishTelegramDelivery(input: TelegramDeliveryResult): Promise<void> {
    await this.requestJson('POST', '/api/channels/telegram/finish', input);
  }

  async stopTelegram(identity: TelegramTransport, target: ChannelBoundChat) {
    return z
      .object({ stopped: z.boolean() })
      .parse(
        await this.requestJson('POST', '/api/channels/telegram/stop', { ...identity, ...target }),
      ).stopped;
  }

  async listBindings(channel?: ChannelId): Promise<ChannelBinding[]> {
    const query = channel ? `?channel=${encodeURIComponent(channel)}` : '';
    const data = await this.requestJson<{ items: unknown[] }>(
      'GET',
      `/api/channels/bindings${query}`,
    );
    return z.array(channelBindingSchema).parse(data.items);
  }

  async upsertBinding(input: {
    id: string;
    channel: ChannelId;
    chatId: string;
    label: string;
    username: string | null;
  }): Promise<ChannelBinding> {
    const data = await this.requestJson<{ binding: unknown }>(
      'POST',
      '/api/channels/bindings',
      input,
    );
    return channelBindingSchema.parse(data.binding);
  }

  async deleteBinding(channel: ChannelId, chatId: string): Promise<boolean> {
    const data = await this.requestJson<{ deleted: boolean }>(
      'DELETE',
      `/api/channels/bindings/${encodeURIComponent(channel)}/${encodeURIComponent(chatId)}`,
    );
    return Boolean(data.deleted);
  }

  async listChannelProjects() {
    return (await this.fetchBootstrap()).projects.filter(({ available }) => available);
  }

  async setMobileApproval(input: ChannelBoundChat & { enabled: boolean }): Promise<void> {
    await this.requestJson<unknown>('PUT', '/api/channels/approvals/settings', input);
  }

  async transcribeTelegramVoice(input: {
    audioBase64: string;
    mimeType: string;
    model?: string;
  }): Promise<{ text: string; model: string }> {
    return await this.requestJson<{ text: string; model: string }>(
      'POST',
      '/api/channels/telegram/transcribe',
      input,
    );
  }

  async uploadSessionAttachment(
    sessionId: string,
    name: string,
    contentBase64: string,
  ): Promise<{ id: string; name: string }> {
    const data = await this.requestJson<{ attachment: { id: string; name: string } }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/attachments`,
      { name, contentBase64 },
    );
    return { id: data.attachment.id, name: data.attachment.name };
  }

  async updateChannelPreferences(input: {
    channel: ChannelId;
    chatId: string;
    bindingId: string;
    mirrorDesktopReplies?: boolean;
  }): Promise<void> {
    await this.requestJson<unknown>('PUT', '/api/channels/preferences', input);
  }

  async getSessionDraft(sessionId: string): Promise<Draft | null> {
    const data = await this.requestJson<{ session?: { draft?: Draft } }>(
      'GET',
      `/api/sessions/${encodeURIComponent(sessionId)}`,
    );
    return data.session?.draft ?? null;
  }

  async updateSessionConfig(
    sessionId: string,
    patch: { model?: string; effort?: ReasoningEffort | null },
  ): Promise<void> {
    const current = await this.getSessionDraft(sessionId);
    const base: Draft = current ?? {
      text: '',
      contextPaths: [],
      attachmentIds: [],
      extensionSelections: [],
      mode: 'readonly',
    };
    const next: Draft = { ...base };
    if (patch.model !== undefined) {
      if (next.model !== patch.model) {
        delete next.effort;
      }
      next.model = patch.model;
    }
    if (patch.effort !== undefined) {
      if (patch.effort === null) delete next.effort;
      else next.effort = patch.effort;
    }
    await this.requestJson<unknown>('PATCH', `/api/sessions/${encodeURIComponent(sessionId)}`, {
      draft: next,
    });
  }

  async listProjectSessions(projectId: string | null) {
    const boot = await this.fetchBootstrap();
    return boot.sessions
      .filter((s) => s.status === 'active' && s.projectId === projectId)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async getRecentMessages(sessionId: string, limit = 8) {
    type PageShape = {
      items?: Array<{ role: string; text: string; createdAt?: string }>;
      total?: number;
      nextOffset?: number | null;
    };
    const safeLimit = Math.max(1, Math.min(200, limit));
    const first = await this.requestJson<PageShape>(
      'GET',
      `/api/sessions/${encodeURIComponent(sessionId)}/messages?limit=${safeLimit}`,
    );
    if (first.nextOffset !== null && first.nextOffset !== undefined && typeof first.total === 'number') {
      const tailOffset = Math.max(0, first.total - safeLimit);
      const tail = await this.requestJson<PageShape>(
        'GET',
        `/api/sessions/${encodeURIComponent(sessionId)}/messages?offset=${tailOffset}&limit=${safeLimit}`,
      );
      return tail.items ?? [];
    }
    return (first.items ?? []).slice(-safeLimit);
  }

  async listAvailableModels(): Promise<{ current: string; models: Array<{ id: string; label: string }> }> {
    const [boot, data] = await Promise.all([
      this.fetchBootstrap(),
      this.requestJson<{
        models?: Array<{ id?: string; name?: string; label?: string }>;
      }>('GET', '/api/models').catch(() => ({ models: [] })),
    ]);
    const current = boot.config?.model ?? '';
    const models = (data.models ?? [])
      .filter((m): m is { id: string; name?: string; label?: string } => typeof m.id === 'string' && m.id.length > 0)
      .map((m) => ({ id: m.id, label: m.label || m.name || m.id }));
    return { current, models };
  }

  async getGitStatus(projectId: string) {
    const base = `/api/projects/${encodeURIComponent(projectId)}/git/worktrees/${encodeURIComponent(projectId)}`;
    const [raw, summary] = await Promise.all([
      this.requestJson<{
        files?: Array<{
          kind: 'tracked' | 'untracked' | 'unmerged';
          path: string;
          index?: string;
          worktree?: string;
        }>;
      }>('GET', `${base}/status`),
      this.requestJson<{ branch?: string | null }>('GET', `${base}/commit-summary`).catch(() => ({
        branch: null,
      })),
    ]);
    const files = raw.files ?? [];
    const staged = files
      .filter((f) => f.kind === 'tracked' && f.index && f.index !== '.')
      .map((f) => ({ path: f.path, status: f.index }));
    const unstaged = files
      .filter((f) => f.kind === 'tracked' && f.worktree && f.worktree !== '.')
      .map((f) => ({ path: f.path, status: f.worktree }));
    const untracked = files.filter((f) => f.kind === 'untracked').map((f) => ({ path: f.path }));
    return {
      branch: summary.branch ?? undefined,
      staged,
      unstaged,
      untracked,
    };
  }

  async getGitDiff(projectId: string, layer: 'unstaged' | 'staged' = 'unstaged') {
    const status = await this.getGitStatus(projectId);
    const targets = (layer === 'staged' ? status.staged : status.unstaged).slice(0, 15);
    if (targets.length === 0) return '';
    const base = `/api/projects/${encodeURIComponent(projectId)}/git/worktrees/${encodeURIComponent(projectId)}`;
    const chunks: string[] = [];
    for (const file of targets) {
      try {
        const res = await this.requestJson<{ text?: string; binary?: boolean }>(
          'GET',
          `${base}/diff?path=${encodeURIComponent(file.path)}&layer=${layer}`,
        );
        if (res.binary) chunks.push(`# ${file.path} (binary file)`);
        else if (res.text) chunks.push(res.text);
      } catch {
        // Skip files whose state changed mid-export.
      }
    }
    return chunks.join('\n\n');
  }

  async triggerQuickAiCommit(projectId: string) {
    const base = `/api/projects/${encodeURIComponent(projectId)}/git/worktrees/${encodeURIComponent(projectId)}`;
    const draft = await this.requestJson<{
      version: string;
      title: string;
      body?: string;
    }>('POST', `${base}/commit-draft`, {
      locale: 'zh-CN',
      generate: true,
      includeUnstaged: true,
    });
    const committed = await this.requestJson<{ oid?: string; title?: string; subject?: string }>(
      'POST',
      `${base}/commit`,
      {
        version: draft.version,
        title: draft.title,
        body: draft.body ?? '',
        includeUnstaged: true,
      },
    );
    return {
      commit: {
        oid: committed.oid,
        subject: committed.title ?? committed.subject ?? draft.title,
      },
    };
  }

  async getMobileApproval(input: ChannelApprovalPreviewRequest) {
    return channelApprovalPreviewSchema.parse(
      await this.requestJson<unknown>('POST', '/api/channels/approvals/preview', input),
    );
  }

  async decideMobileApproval(input: ChannelApprovalDecision): Promise<void> {
    await this.requestJson<unknown>('POST', '/api/channels/approvals/decision', input);
  }

  async getChannelActivity(channel: ChannelId, chatId: string, bindingId: string) {
    return channelActivitySchema.parse(
      await this.requestJson<unknown>(
        'GET',
        `/api/channels/activity/${encodeURIComponent(channel)}/${encodeURIComponent(chatId)}?${new URLSearchParams({ bindingId })}`,
      ),
    );
  }

  async getChannelSession(
    channel: ChannelId,
    chatId: string,
  ): Promise<ChannelSessionMapping | null> {
    const data = await this.requestJson<{ session: unknown | null }>(
      'GET',
      `/api/channels/sessions/${encodeURIComponent(channel)}/${encodeURIComponent(chatId)}`,
    );
    return data.session ? channelSessionMappingSchema.parse(data.session) : null;
  }

  async resolveChannelSession(input: ChannelSessionResolve): Promise<ChannelSessionMapping> {
    const data = await this.requestJson<{ session: unknown }>(
      'POST',
      '/api/channels/sessions',
      input,
    );
    return channelSessionMappingSchema.parse(data.session);
  }

  async setChannelSession(input: ChannelSessionTarget): Promise<ChannelSessionMapping> {
    const data = await this.requestJson<{ session: unknown }>(
      'PUT',
      '/api/channels/sessions',
      input,
    );
    return channelSessionMappingSchema.parse(data.session);
  }

  async startSessionMessage(
    mapping: ChannelSessionMapping,
    text: string,
    privateChat = false,
  ): Promise<{ runId: string }> {
    const data = await this.requestJson<unknown>('POST', '/api/channels/messages', {
      channel: mapping.channel,
      chatId: mapping.chatId,
      routeRevision: mapping.routeRevision,
      privateChat,
      text,
      idempotencyKey: randomUUID(),
    });
    const parsed = sendMessageResponseSchema.parse(data);
    if (!parsed.run) {
      throw new Error('当前会话已有任务正在执行，消息已进入桌面端队列。');
    }
    return { runId: parsed.run.id };
  }

  async stopRun(runId: string): Promise<void> {
    await this.requestJson<unknown>('POST', `/api/runs/${encodeURIComponent(runId)}/stop`, {});
  }

  async getAssistantText(sessionId: string, runId: string): Promise<string> {
    const fetchPage = async (offset: number) =>
      (await this.requestJson<{
        items?: unknown[];
        total?: number;
        nextOffset?: number | null;
      }>(
        'GET',
        `/api/sessions/${encodeURIComponent(sessionId)}/messages?offset=${offset}&limit=200`,
      ));
    let data = await fetchPage(0);
    if (data.nextOffset !== null && data.nextOffset !== undefined && typeof data.total === 'number') {
      data = await fetchPage(Math.max(0, data.total - 200));
    }
    const parsed = messagesListResponseSchema.parse(data);
    return parsed.items
      .filter((item) => item.runId === runId && item.role === 'assistant')
      .map((item) => item.text)
      .join('\n');
  }

  subscribeEvents(onEvent: (event: RunEvent) => void): () => void {
    const controller = new AbortController();
    let stopped = false;

    const pump = async () => {
      while (!stopped && !controller.signal.aborted) {
        const conn = this.getConnection();
        if (!conn) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        try {
          const res = await fetch(new URL('/api/events', conn.origin), {
            headers: {
              [desktopPairingHeader]: conn.pairing,
              accept: 'text/event-stream',
            },
            signal: controller.signal,
          });
          if (!res.ok || !res.body) {
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (!stopped) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() ?? '';
            for (const block of blocks) {
              const dataLines = block
                .split('\n')
                .filter((line) => line.startsWith('data:'))
                .map((line) => line.slice(5).trim());
              if (!dataLines.length) continue;
              const raw = dataLines.join('\n');
              try {
                const parsed = JSON.parse(raw) as Partial<RunEvent>;
                if (typeof parsed.type === 'string' && typeof parsed.runId === 'string') {
                  onEvent(parsed as RunEvent);
                }
              } catch {
                // Ignore non-RunEvent payloads like cursor-reset
              }
            }
          }
        } catch {
          if (!stopped && !controller.signal.aborted) {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      }
    };

    void pump();
    return () => {
      stopped = true;
      controller.abort();
    };
  }
}
