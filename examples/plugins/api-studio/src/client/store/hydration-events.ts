/**
 * @file examples/plugins/api-studio/src/client/store/hydration-events.ts
 * @implementation 订阅 Worker 侧推送的 mock.status、ws.event、sse.event 与 state.updated 实时事件并同步到 Store。
 * @updated 2026-12-27T05:25:00-06:00
 */

import {
  MAX_SSE_AGGREGATED_CHARS,
  MAX_SSE_EVENTS,
  MAX_WS_MESSAGES,
  type HistoryEntry,
  type MockServerState,
  type PersistedPluginState,
  type SseEventPayload,
  type WorkspaceBootstrapPayload,
  type WorkspaceSnapshot,
  type WsEventPayload,
} from '../../shared/types.js';
import type { StoreRuntime } from './types.js';

export interface WorkerEventSyncCallbacks {
  applyBootstrap: (bootstrap: WorkspaceBootstrapPayload) => void;
  applySnapshot: (snapshot: WorkspaceSnapshot) => void;
  persistState: (
    next?: Partial<PersistedPluginState>,
    nextHistory?: HistoryEntry[],
  ) => Promise<void>;
}

export async function registerWorkerEventSubscription(
  runtime: StoreRuntime,
  projectId: string | null,
  seq: number,
  callbacks: WorkerEventSyncCallbacks,
): Promise<(() => void) | null> {
  return runtime.sdk.worker
    .onEvent(
      (ev) => {
        if (runtime.refs.disposed || seq !== runtime.refs.hydrateSeq) return;
        if (ev.event === 'mock.status' && ev.payload && typeof ev.payload === 'object') {
          runtime.setState({ mock: ev.payload as MockServerState });
        } else if (ev.event === 'ws.event' && ev.payload && typeof ev.payload === 'object') {
          const wsEv = ev.payload as WsEventPayload;
          if (wsEv.type === 'state' && wsEv.state) {
            runtime.setState({ ws: wsEv.state });
          } else if (wsEv.type === 'frame' && wsEv.frame) {
            const exists = runtime.getState().ws.messages.some((m) => m.id === wsEv.frame.id);
            if (!exists) {
              runtime.setState({
                ws: {
                  ...runtime.getState().ws,
                  messages: [...runtime.getState().ws.messages, wsEv.frame].slice(-MAX_WS_MESSAGES),
                },
              });
            }
          }
        } else if (ev.event === 'sse.event' && ev.payload && typeof ev.payload === 'object') {
          const sseEv = ev.payload as SseEventPayload;
          if (sseEv.type === 'state' && sseEv.state) {
            runtime.setState({ sse: sseEv.state });
          } else if (sseEv.type === 'event' && sseEv.event) {
            const exists = runtime.getState().sse.events.some((m) => m.id === sseEv.event.id);
            if (!exists) {
              runtime.setState({
                sse: {
                  ...runtime.getState().sse,
                  ttftMs: sseEv.stats.ttftMs,
                  durationMs: sseEv.stats.durationMs,
                  totalBytes: sseEv.stats.totalBytes,
                  eventCount: sseEv.stats.eventCount,
                  droppedEvents: sseEv.stats.droppedEvents,
                  aggregatedText: sseEv.event.llmDelta
                    ? (runtime.getState().sse.aggregatedText + sseEv.event.llmDelta).slice(
                        0,
                        MAX_SSE_AGGREGATED_CHARS,
                      )
                    : runtime.getState().sse.aggregatedText,
                  aggregatedReasoning: sseEv.event.llmReasoningDelta
                    ? (
                        runtime.getState().sse.aggregatedReasoning + sseEv.event.llmReasoningDelta
                      ).slice(0, MAX_SSE_AGGREGATED_CHARS)
                    : runtime.getState().sse.aggregatedReasoning,
                  ...(sseEv.stats.aggregatedTruncated ? { aggregatedTruncated: true } : {}),
                  events: [...runtime.getState().sse.events, sseEv.event].slice(-MAX_SSE_EVENTS),
                },
              });
            }
          }
        } else if (ev.event === 'state.updated') {
          if (runtime.refs.workerStorageMode === 'sqlite') {
            void runtime.sdk.worker
              .call<WorkspaceBootstrapPayload>('workspace.bootstrap', {}, { projectId })
              .then((fresh) => {
                if (
                  !runtime.refs.disposed &&
                  seq === runtime.refs.hydrateSeq &&
                  fresh &&
                  fresh.storageMode === 'sqlite'
                ) {
                  callbacks.applyBootstrap(fresh);
                }
              })
              .catch(() => undefined);
          } else {
            void runtime.sdk.worker
              .call<WorkspaceSnapshot>('state.get', {}, { projectId })
              .then((fresh) => {
                if (!runtime.refs.disposed && seq === runtime.refs.hydrateSeq) {
                  callbacks.applySnapshot(fresh);
                  void callbacks.persistState(fresh, fresh.history);
                }
              })
              .catch(() => undefined);
          }
        }
      },
      { projectId },
    )
    .catch(() => null);
}
