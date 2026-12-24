/**
 * @file 订阅运行事件并刷新工作台数据，同时安全分发实时 UI 动作意图。
 * @implementation 从游标建立 SSE，合并查询失效请求并分发结束通知；对 ui.action 执行实时游标水位、时效窗口与当前会话三重校验以防止断线重连回放。
 * @updated 2026-12-23T18:17:00-08:00
 */
import { useEffect, useEffectEvent } from 'react';
import { publishEditorExtensionsUpdatedEvent } from './editor-extensions/events-bus';
import { publishLspDiagnosticsEvent, publishLspProgressEvent } from './lsp/events-bus';
import type { QueryClient } from '@tanstack/react-query';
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
import { branchWaveKeys } from '@/use-query/browser/use-branch-orchestration';
import { ticketKeys } from '@/use-query/tickets/keys';
import { keys } from '@/use-query/workspace/keys';
import { acceptSessionDeletionEvent } from '@features/session-deletion';
import { notifyLiveRunFinished } from '@features/voice-tts';
import { notifyRunFinished, notifyScheduledTaskResult } from '@/notifications';
import { actions, store } from './store';

export { keys } from '@/use-query/workspace/keys';

const UI_ACTION_MAX_AGE_MS = 15_000;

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

type RefreshKey = readonly [string, ...unknown[]];
export function useRunEvents(client: QueryClient, cursor?: number, viewedSessionId?: string) {
  const ready = cursor !== undefined;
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
  const dispatchLiveRunFinished = useEffectEvent((event: RunEvent, minLiveEventId: number) => {
    if (event.id <= minLiveEventId) return;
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
    let latest = cursor ?? 0;
    let minLiveEventId = latest;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pending = new Map<string, RefreshKey>();
    const running = new Set<string>();
    const source = new EventSource(`/api/events?after=${latest}`);
    function scheduleRefresh() {
      if (disposed || timer || ![...pending.keys()].some((hash) => !running.has(hash))) return;
      timer = setTimeout(() => {
        timer = undefined;
        for (const [hash, key] of pending) {
          if (running.has(hash)) continue;
          pending.delete(hash);
          running.add(hash);
          const alreadyFetching = client.isFetching({ queryKey: key }) > 0;
          // An event can arrive after an in-flight request captured an older snapshot.
          void client.invalidateQueries({ queryKey: key }, { cancelRefetch: false }).finally(() => {
            running.delete(hash);
            if (disposed) return;
            if (alreadyFetching) pending.set(hash, key);
            scheduleRefresh();
          });
        }
      }, 180);
    }
    function schedule(...queryKeys: RefreshKey[]) {
      queryKeys.forEach((queryKey) => pending.set(JSON.stringify(queryKey), queryKey));
      scheduleRefresh();
    }
    function refreshVisible() {
      schedule(
        keys.bootstrap,
        keys.sessions,
        keys.runs,
        keys.artifacts,
        keys.trace,
        keys.schedules,
        channelKeys.all,
        sideChatKeys.all,
        branchWaveKeys.all,
        ['snapshot'],
      );
    }
    source.onopen = () => {
      store.dispatch(actions.setConnected(true));
      refreshVisible();
    };
    source.onerror = () => store.dispatch(actions.setConnected(false));
    source.addEventListener('cursor-reset', (event) => {
      latest = Number((event as MessageEvent).lastEventId) || 0;
      minLiveEventId = latest;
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
    source.onmessage = (message) => {
      const id = Number(message.lastEventId);
      if (!Number.isSafeInteger(id) || id <= latest) return;
      latest = id;
      let event: RunEvent;
      try {
        event = JSON.parse(message.data) as RunEvent;
      } catch {
        return;
      }
      if (event?.type === 'session.deletion.accepted') {
        acceptSessionDeletionEvent(client, event.payload);
        return;
      }
      if (!event || typeof event.type !== 'string') return;
      if (event.type === 'ui.action') {
        dispatchLiveUiAction(event, minLiveEventId);
        return;
      }
      if (event.sessionId) schedule(keys.snapshot(event.sessionId));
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
              status?: RunStatus;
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
        const finished = payload?.status === 'completed' || payload?.status === 'failed';
        const shouldPopup =
          finished &&
          (payload?.notify === true ||
            (payload?.status === 'completed' && payload?.notifyPolicy !== 'never'));
        if (shouldPopup) {
          notifyScheduledTaskResult({
            taskTitle: payload?.taskTitle,
            status: payload?.status,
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
        dispatchLiveRunFinished(event, minLiveEventId);
        notifyRunFinished(
          (event.payload as { status?: RunStatus } | undefined)?.status,
          event.sessionId,
        );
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
      store.dispatch(actions.setConnected(false));
    };
    // The initial cursor comes from bootstrap. EventSource owns the live cursor after opening.
  }, [client, ready]);
}
