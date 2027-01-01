/**
 * @file 订阅运行事件并刷新工作台数据，同时安全分发实时 UI 动作意图与通知。
 * @implementation 从游标建立 SSE，基于 TanStack Query meta.refreshOnSseReconnect predicate 执行重连全域刷新，按 hash 维护单次 dirtyAfterInflight 标记消除 180ms 忙等，并以重连水位线与空 lastEventId 边界保护弹窗/TTS 与事件投递。单个 SSE 按事件紧急程度调度时间线增量和作用域回收。
 * @updated 2027-01-01T16:19:00+08:00
 */
import { scheduleTranscriptWake } from '@/use-query/sessions/transcript-query';
import {
  listenTranscriptEvents,
  notifyTranscriptRunEvent,
} from '@/use-query/sessions/transcript-events';
import { useEffect, useEffectEvent } from 'react';
import {
  publishEditorExtensionsUpdatedEvent,
  publishSnippetsUpdatedEvent,
} from './editor-extensions/events-bus';
import { snippetKeys } from '@/use-query/snippets';
import { refreshAllSubscribedEditorExtensions } from './editor-extensions/store';
import { publishLspDiagnosticsEvent, publishLspProgressEvent } from './lsp/events-bus';
import {
  notifyLogStreamSseReconnected,
  publishLogStreamUpdatedEvent,
} from '@/use-query/log-streams';
import type { Query, QueryClient, QueryFilters, QueryKey } from '@tanstack/react-query';
import { uiActionEventPayloadSchema, type UiActionEventPayload } from '@shared/actions';
import type { RunEvent, RunStatus } from '@shared/types';
import { channelIdSchema } from '@shared/channels/channels';
import { channelKeys } from '@/use-query/channels/keys';
import { pluginKeys } from '@/use-query/plugins/keys';
import { notifyPluginStorageUpdated } from './plugins/external/storage-events';
import {
  notifyTerminalDispose,
  resolveTerminalDisposeScopeFromPluginEvent,
} from '@/use-query/terminal/runtime-lifecycle';
import { sideChatKeys } from '@/use-query/side-chats/keys';
import { branchWaveKeys } from '@/use-query/branch-orchestration/use-branch-orchestration';
import { ticketKeys } from '@/use-query/tickets/keys';
import { keys } from '@/use-query/workspace/keys';
import {
  clearLiveScriptOutput,
  publishLiveScriptOutputEvent,
} from '@/use-query/schedules/live-output-store';
import { acceptSessionDeletionEvent } from '@features/session-deletion';
import { notifyLiveRunFinished } from '@features/voice-tts';
import { notifyRunFinished, notifyScheduledTaskResult } from '@/notifications';
import { actions, store } from './store';

export { keys } from '@/use-query/workspace/keys';

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: {
      refreshOnSseReconnect?: boolean;
    };
  }
}

const UI_ACTION_MAX_AGE_MS = 15_000;
const SSE_RECONNECT_REFRESH_HASH = '__sse_reconnect_visible__';

type RefreshKey = readonly [string, ...unknown[]];

interface RefreshTarget {
  readonly filters: QueryFilters;
}

const SSE_RECONNECT_FALLBACK_PREFIXES: readonly RefreshKey[] = [
  keys.bootstrap,
  keys.sessions,
  keys.runs,
  keys.artifacts,
  keys.trace,
  keys.schedules,
  channelKeys.all,
  sideChatKeys.all,
  branchWaveKeys.all,
  ticketKeys.all,
  pluginKeys.all,
  ['snapshot'],
];

function matchesQueryKeyPrefix(queryKey: QueryKey, prefix: RefreshKey): boolean {
  if (queryKey.length < prefix.length) return false;
  return prefix.every((segment, index) => queryKey[index] === segment);
}

export function shouldRefreshQueryOnSseReconnect(query: Query): boolean {
  const flag = query.meta?.refreshOnSseReconnect;
  if (flag === false) return false;
  if (flag === true) return true;
  return SSE_RECONNECT_FALLBACK_PREFIXES.some((prefix) =>
    matchesQueryKeyPrefix(query.queryKey, prefix),
  );
}

type ParsedEventId =
  | { readonly kind: 'empty' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'number'; readonly value: number };

function parseLastEventId(lastEventId: string | undefined): ParsedEventId {
  if (typeof lastEventId !== 'string') return { kind: 'empty' };
  const trimmed = lastEventId.trim();
  if (!trimmed) return { kind: 'empty' };
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return { kind: 'invalid' };
  return { kind: 'number', value: parsed };
}

function parseCursorResetEvent(event: MessageEvent): number {
  const parsedId = parseLastEventId(event.lastEventId);
  if (parsedId.kind === 'number') return parsedId.value;
  if (typeof event.data === 'string' && event.data.trim()) {
    try {
      const parsed: unknown = JSON.parse(event.data);
      if (typeof parsed === 'object' && parsed !== null && 'cursor' in parsed) {
        const cursorValue = (parsed as { readonly cursor?: unknown }).cursor;
        if (
          typeof cursorValue === 'number' &&
          Number.isSafeInteger(cursorValue) &&
          cursorValue >= 0
        ) {
          return cursorValue;
        }
      }
    } catch {
      // Ignore malformed cursor-reset payloads.
    }
  }
  return 0;
}

function isLiveNotificationEvent(
  event: RunEvent,
  eventId: number | null,
  minLiveEventId: number,
  reconnectWatermarkMs: number | null,
): boolean {
  if (eventId !== null && eventId <= minLiveEventId) return false;
  if (reconnectWatermarkMs !== null) {
    const eventAtMs = Date.parse(event.at);
    if (Number.isFinite(eventAtMs) && eventAtMs <= reconnectWatermarkMs) {
      return false;
    }
  }
  return true;
}

export function shouldAcceptLiveUiActionEvent(
  event: RunEvent,
  options: {
    minLiveEventId: number;
    viewedSessionId?: string;
    nowMs?: number;
    maxAgeMs?: number;
  },
): UiActionEventPayload | null {
  if (event.type !== 'ui.action') return null;
  if (event.id <= options.minLiveEventId) return null;
  if (!options.viewedSessionId || event.sessionId !== options.viewedSessionId) return null;
  const eventAtMs = Date.parse(event.at);
  const nowMs = options.nowMs ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? UI_ACTION_MAX_AGE_MS;
  if (Number.isFinite(eventAtMs) && nowMs - eventAtMs > maxAgeMs) {
    return null;
  }
  const parsed = uiActionEventPayloadSchema.safeParse(event.payload);
  return parsed.success ? parsed.data : null;
}

export function useRunEvents(client: QueryClient, cursor?: number, viewedSessionId?: string) {
  const ready = cursor !== undefined;
  // Intentionally non-reactive: read initial cursor once when SSE connects so cursor refreshes never reconnect EventSource.
  const readInitialCursor = useEffectEvent(() => cursor ?? 0);
  const markUnseenOutcome = useEffectEvent((event: RunEvent) => {
    const status = event.payload?.status;
    if (
      typeof event.sessionId === 'string' &&
      event.sessionId &&
      event.sessionId !== viewedSessionId &&
      (status === 'completed' || status === 'failed' || status === 'interrupted')
    ) {
      store.dispatch(actions.markRunOutcome({ sessionId: event.sessionId, status }));
    }
  });
  const dispatchLiveRunFinished = useEffectEvent((event: RunEvent, isLive: boolean) => {
    if (!isLive) return;
    if (!viewedSessionId || event.sessionId !== viewedSessionId) return;
    const status = (event.payload as { status?: RunStatus } | undefined)?.status;
    if (status !== 'completed') return;
    notifyLiveRunFinished({
      sessionId: event.sessionId,
      runId: event.runId,
      status,
    });
  });
  const dispatchLiveUiAction = useEffectEvent((event: RunEvent, minLiveEventId: number) => {
    const accepted = shouldAcceptLiveUiActionEvent(event, {
      minLiveEventId,
      viewedSessionId,
    });
    if (!accepted) return;
    store.dispatch(
      actions.requestUiAction({
        sessionId: event.sessionId,
        projectId: accepted.projectId,
        target: accepted.target,
      }),
    );
  });
  useEffect(() => {
    if (viewedSessionId) store.dispatch(actions.acknowledgeRunOutcome(viewedSessionId));
  }, [viewedSessionId]);
  useEffect(() => {
    if (!ready) return;
    let latest = readInitialCursor();
    let minLiveEventId = latest;
    let hasOpenedOnce = false;
    let reconnectWatermarkMs: number | null = null;
    let serverClockOffsetMs: number | null = null;
    let disposed = false;
    const estimateServerNowMs = () =>
      serverClockOffsetMs !== null ? Date.now() - serverClockOffsetMs : Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pending = new Map<string, RefreshTarget>();
    const running = new Set<string>();
    const dirtyAfterInflight = new Map<string, RefreshTarget>();
    const source = new EventSource(`/api/events?after=${latest}`);
    function scheduleRefresh() {
      if (disposed || timer || ![...pending.keys()].some((hash) => !running.has(hash))) return;
      timer = setTimeout(() => {
        timer = undefined;
        for (const [hash, target] of [...pending.entries()]) {
          if (running.has(hash)) continue;
          pending.delete(hash);
          running.add(hash);
          void client
            .invalidateQueries(target.filters, { cancelRefetch: false })
            .catch(() => {})
            .finally(() => {
              running.delete(hash);
              if (disposed) return;
              const dirtyTarget = dirtyAfterInflight.get(hash);
              if (dirtyTarget) {
                dirtyAfterInflight.delete(hash);
                pending.set(hash, dirtyTarget);
              }
              scheduleRefresh();
            });
        }
      }, 180);
    }
    function enqueueTarget(hash: string, target: RefreshTarget) {
      if (running.has(hash)) {
        dirtyAfterInflight.set(hash, target);
        return;
      }
      pending.set(hash, target);
      scheduleRefresh();
    }
    function schedule(...queryKeys: RefreshKey[]) {
      queryKeys.forEach((queryKey) => {
        enqueueTarget(JSON.stringify(queryKey), { filters: { queryKey } });
      });
    }
    function refreshVisible() {
      scheduleTranscriptWake(client);
      enqueueTarget(SSE_RECONNECT_REFRESH_HASH, {
        filters: { predicate: shouldRefreshQueryOnSseReconnect },
      });
      refreshAllSubscribedEditorExtensions();
    }
    source.onopen = () => {
      store.dispatch(actions.setConnected(true));
      minLiveEventId = Math.max(minLiveEventId, latest);
      if (hasOpenedOnce) {
        reconnectWatermarkMs = estimateServerNowMs();
        notifyLogStreamSseReconnected();
      }
      hasOpenedOnce = true;
      refreshVisible();
    };
    listenTranscriptEvents(source, client, () => schedule(keys.bootstrap));
    source.onerror = () => store.dispatch(actions.setConnected(false));
    source.addEventListener('cursor-reset', (event) => {
      const resetCursor = parseCursorResetEvent(event as MessageEvent);
      latest = resetCursor;
      minLiveEventId = resetCursor;
      reconnectWatermarkMs = estimateServerNowMs();
      notifyLogStreamSseReconnected();
      refreshVisible();
    });
    source.addEventListener('lsp.diagnostics', (event) => {
      try {
        const parsed: unknown = JSON.parse((event as MessageEvent).data);
        if (typeof parsed === 'object' && parsed !== null && 'payload' in parsed) {
          publishLspDiagnosticsEvent((parsed as { payload?: unknown }).payload);
        }
      } catch {
        // Ignore malformed ephemeral diagnostics frames.
      }
    });
    source.addEventListener('branch_orchestration.updated', () => {
      schedule(branchWaveKeys.all);
    });
    source.addEventListener('schedule.run.output', (event) => {
      try {
        const parsed: unknown = JSON.parse((event as MessageEvent).data);
        if (typeof parsed === 'object' && parsed !== null && 'payload' in parsed) {
          publishLiveScriptOutputEvent((parsed as { payload?: unknown }).payload);
        }
      } catch {
        // Ignore malformed ephemeral schedule live output frames.
      }
    });
    source.addEventListener('log_stream.updated', (event) => {
      try {
        const parsed: unknown = JSON.parse((event as MessageEvent).data);
        if (typeof parsed === 'object' && parsed !== null && 'payload' in parsed) {
          publishLogStreamUpdatedEvent((parsed as { payload?: unknown }).payload);
        }
      } catch {
        // Ignore malformed ephemeral log stream frames.
      }
    });
    source.addEventListener('lsp.progress', (event) => {
      try {
        const parsed: unknown = JSON.parse((event as MessageEvent).data);
        if (typeof parsed === 'object' && parsed !== null && 'payload' in parsed) {
          publishLspProgressEvent((parsed as { payload?: unknown }).payload);
        }
      } catch {
        // Ignore malformed ephemeral progress frames.
      }
    });
    source.addEventListener('editor-extensions.updated', (event) => {
      try {
        const parsed: unknown = JSON.parse((event as MessageEvent).data);
        if (typeof parsed === 'object' && parsed !== null && 'payload' in parsed) {
          publishEditorExtensionsUpdatedEvent((parsed as { payload?: unknown }).payload);
        }
      } catch {
        // Ignore malformed ephemeral editor-extensions frames.
      }
    });
    source.addEventListener('editor-extensions.snippets-updated', (event) => {
      try {
        const parsed: unknown = JSON.parse((event as MessageEvent).data);
        if (typeof parsed === 'object' && parsed !== null && 'payload' in parsed) {
          publishSnippetsUpdatedEvent((parsed as { payload?: unknown }).payload);
        }
        void client.invalidateQueries({ queryKey: snippetKeys.all });
      } catch {
        // Ignore malformed ephemeral snippet-update frames.
      }
    });
    source.onmessage = (message) => {
      const parsedLastEventId = parseLastEventId(message.lastEventId);
      if (parsedLastEventId.kind === 'invalid') return;
      if (parsedLastEventId.kind === 'number' && parsedLastEventId.value <= latest) return;
      let event: RunEvent;
      try {
        event = JSON.parse(message.data) as RunEvent;
      } catch {
        return;
      }
      let resolvedEventId: number | null = null;
      if (parsedLastEventId.kind === 'number') {
        resolvedEventId = parsedLastEventId.value;
        latest = resolvedEventId;
      } else if (typeof event?.id === 'number' && Number.isSafeInteger(event.id) && event.id > 0) {
        if (event.id <= latest) return;
        resolvedEventId = event.id;
        latest = resolvedEventId;
      }
      if (event?.type === 'session.deletion.accepted') {
        acceptSessionDeletionEvent(client, event.payload);
        return;
      }
      if (!event || typeof event.type !== 'string') return;
      const isLiveEvent = isLiveNotificationEvent(
        event,
        resolvedEventId,
        minLiveEventId,
        reconnectWatermarkMs,
      );
      if (isLiveEvent) {
        const eventAtMs = Date.parse(event.at);
        if (Number.isFinite(eventAtMs)) {
          if (reconnectWatermarkMs !== null) {
            reconnectWatermarkMs = null;
          }
          serverClockOffsetMs = Date.now() - eventAtMs;
        }
      }
      if (event.type === 'ui.action') {
        if (isLiveEvent) {
          dispatchLiveUiAction(event, minLiveEventId);
        }
        return;
      }
      if (event.sessionId) {
        const urgent = notifyTranscriptRunEvent(client, event);
        if (urgent || event.type === 'message.delta' || event.type.startsWith('tool.')) {
          const queryKey = keys.snapshot(event.sessionId);
          enqueueTarget(JSON.stringify([...queryKey, 'legacy']), {
            filters: { queryKey, exact: true },
          });
        } else schedule(keys.snapshot(event.sessionId));
      }
      if (event.type === 'message.delta') return;
      if (event.type.startsWith('session.') && typeof event.payload?.parentSessionId === 'string') {
        schedule(sideChatKeys.list(event.payload.parentSessionId));
      }
      if (event.runId) schedule(['trace', event.runId]);
      if (
        event.type.startsWith('run.') ||
        event.type.startsWith('session.') ||
        event.type.startsWith('permission.')
      ) {
        schedule(keys.sessions, keys.runs);
      }
      if (event.type === 'artifact.created') schedule(keys.artifacts);
      if (event.type.startsWith('schedule.')) schedule(keys.schedules);
      if (event.type === 'schedule.run.updated') {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('atelier:schedule-run-updated', { detail: event.payload }),
          );
        }
        const payload = event.payload as
          | {
              runRecordId?: string;
              status?: RunStatus | 'dispatched' | 'skipped';
              notify?: boolean;
              notifyPolicy?: string;
              taskTitle?: string;
              summary?: string;
              error?: string | null;
              exitCode?: number | null;
              durationMs?: number | null;
              outputChanged?: boolean | null;
            }
          | undefined;
        const terminalStatus =
          payload?.status === 'completed' || payload?.status === 'failed'
            ? payload.status
            : undefined;
        if (
          typeof payload?.runRecordId === 'string' &&
          (terminalStatus !== undefined || payload?.status === 'skipped')
        ) {
          clearLiveScriptOutput(payload.runRecordId);
        }
        const shouldPopup =
          terminalStatus !== undefined &&
          (payload?.notify === true ||
            (terminalStatus === 'completed' && payload?.notifyPolicy !== 'never'));
        if (shouldPopup && isLiveEvent) {
          notifyScheduledTaskResult({
            taskTitle: payload?.taskTitle,
            status: terminalStatus,
            sessionId: event.sessionId,
            summary: payload?.summary,
            error: payload?.error,
            exitCode: payload?.exitCode,
            durationMs: payload?.durationMs,
            outputChanged: payload?.outputChanged,
          });
        }
      }
      if (event.type === 'run.finished') {
        markUnseenOutcome(event);
        dispatchLiveRunFinished(event, isLiveEvent);
        if (isLiveEvent) {
          notifyRunFinished(
            (event.payload as { status?: RunStatus } | undefined)?.status,
            event.sessionId,
          );
        }
      }
      if (event.type === 'session.deleted' && typeof event.payload?.sessionId === 'string') {
        store.dispatch(actions.acknowledgeRunOutcome(event.payload.sessionId));
      }
      if (event.type === 'ticket.updated') {
        schedule(ticketKeys.all);
        schedule(keys.bootstrap);
      }
      if (
        event.type === 'settings.plugins.updated' ||
        event.type === 'plugins.catalog.updated' ||
        event.type === 'plugins.storage.updated'
      ) {
        if (event.type === 'plugins.storage.updated' && event.payload) {
          const payload = event.payload as Record<string, unknown>;
          if (
            typeof payload.pluginId === 'string' &&
            typeof payload.scope === 'string' &&
            typeof payload.key === 'string' &&
            (payload.action === 'put' || payload.action === 'delete')
          ) {
            notifyPluginStorageUpdated({
              pluginId: payload.pluginId,
              scope: payload.scope,
              key: payload.key,
              action: payload.action,
            });
          }
        }
        const disposeScope = resolveTerminalDisposeScopeFromPluginEvent(event, minLiveEventId);
        if (disposeScope) {
          notifyTerminalDispose(disposeScope);
        }
        schedule(pluginKeys.all, keys.bootstrap);
      }
      if (event.type === 'channel.session.changed') {
        const channel = channelIdSchema.safeParse(event.payload?.channel);
        if (channel.success) schedule(channelKeys.sessions(channel.data));
      }
      if (
        event.type === 'project.bound' ||
        event.type === 'session.created' ||
        event.type === 'session.updated' ||
        event.type === 'session.deleted' ||
        event.type === 'run.created' ||
        event.type === 'run.finished'
      ) {
        schedule(keys.bootstrap);
      }
    };
    return () => {
      disposed = true;
      clearTimeout(timer);
      source.close();
      pending.clear();
      dirtyAfterInflight.clear();
      store.dispatch(actions.setConnected(false));
    };
    // The initial cursor comes from bootstrap. EventSource owns the live cursor after opening.
  }, [client, ready]);
}
