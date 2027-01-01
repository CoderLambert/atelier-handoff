/**
 * @file 为工作台对话选择互斥的新旧读取路径。
 * @implementation 可见范围按窗口主键补齐控制资料，隐藏范围释放窗口和正文订阅。
 * @updated 2027-01-01T16:17:27+08:00
 */
import { useWindowText } from './transcript-bodies';
import { useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, ApiError } from '@/api/client';
import { snapshotSchema } from '@/api/session-schemas';
import type { Bootstrap } from '@/api/types';
import { supportsSessionTranscript } from '@shared/sessions/performance/recovery';
import { transcriptEntrySchema } from '@shared/sessions/performance/projection';
import {
  isSameTranscriptScope,
  transcriptResponseFields,
} from '@shared/sessions/performance/identity';
import type { TranscriptContextRequest } from '@shared/sessions/performance/context';
import { useSessionSnapshot } from './use-session-snapshot';
import { transcriptMetadataKey, useTranscriptQuery, wakeTranscript } from './transcript-query';
import type { TranscriptVisibility } from './transcript-wake-scheduler';
import type { TranscriptWindow } from './transcript-window';
import { adaptTranscript, type TranscriptMetadata } from './transcript-adapter';
import { bindTranscriptWindow } from './transcript-context';
import { clearTranscriptReceipts } from './transcript-receipt';

const metadataSchema = snapshotSchema.and(
  z.object({
    scope: transcriptResponseFields.scope,
    companions: z.array(transcriptEntrySchema).max(640),
    controls: z.array(transcriptEntrySchema).max(192),
  }),
);
function selection({ scope, entries }: TranscriptWindow): TranscriptContextRequest {
  const runIds = new Set<string>();
  const input: TranscriptContextRequest = {
    instanceId: scope.instanceId,
    generation: scope.generation,
    partMessageIds: [],
    runIds: [],
    artifactIds: [],
    attachmentIds: [],
    subagentIds: [],
    userIds: [],
  };
  const messages = new Set(entries.flatMap((e) => (e.kind === 'message' ? [e.messageId] : [])));
  for (const e of entries) {
    if ((e.kind === 'thinking' || e.kind === 'text-part') && !messages.has(e.messageId))
      input.partMessageIds.push(e.messageId);
    if (e.runId) runIds.add(e.runId);
    if (e.kind === 'artifact') input.artifactIds.push(e.artifactId);
    if (e.kind === 'attachment') input.attachmentIds.push(e.attachmentId);
    if (e.kind === 'subagent') input.subagentIds.push(e.subagentId);
    if (e.kind === 'message' && e.role === 'user') input.userIds.push(e.messageId);
  }
  input.partMessageIds = [...new Set(input.partMessageIds)];
  input.runIds = [...runIds];
  return input;
}
export function useWorkspaceTranscript(
  bootstrap: Bootstrap | undefined,
  sessionId: string | undefined,
  contextProjectId: string | undefined,
  visibility: TranscriptVisibility = 'focused',
) {
  const client = useQueryClient();
  const selected = bootstrap?.sessions.find((s) => s.id === sessionId);
  const projectId =
    selected?.projectId === null ? null : (contextProjectId ?? selected?.projectId ?? null);
  const enabled = supportsSessionTranscript(bootstrap) && !!sessionId;
  const visible = visibility !== 'hidden';
  const legacy = useSessionSnapshot(bootstrap && !enabled && visible ? sessionId : undefined);
  const query = useTranscriptQuery(
    enabled && visible ? sessionId : undefined,
    projectId,
    visibility === 'visible' ? 'visible' : 'focused',
  );
  const window = query.data;
  const input = useMemo(() => window && selection(window), [window]);
  const scope = window?.scope;
  const lastScope = useRef<typeof scope>(undefined);
  useEffect(() => {
    const prior = lastScope.current;
    if (!scope) return;
    if (prior && prior.sessionId === scope.sessionId && !isSameTranscriptScope(prior, scope)) {
      clearTranscriptReceipts(client, prior);
    }
    lastScope.current = scope;
  }, [client, scope]);
  const metadata = useQuery<TranscriptMetadata>({
    queryKey: [...transcriptMetadataKey(sessionId), projectId, input],
    enabled: !!scope,
    gcTime: 5000,
    staleTime: 15000,
    retry: false,
    meta: { refreshOnSseReconnect: true },
    placeholderData: (old) =>
      scope && old && isSameTranscriptScope(scope, old.scope) ? old : undefined,
    queryFn: async ({ signal }) => {
      if (!scope || !input) throw new Error('Missing transcript scope');
      const params = new URLSearchParams();
      if (projectId) params.set('projectId', projectId);
      const data = await api(
        '/api/sessions/' + encodeURIComponent(scope.sessionId) + '/transcript/context?' + params,
        { method: 'POST', body: input, signal, schema: metadataSchema },
      );
      if (
        !isSameTranscriptScope(scope, data.scope) ||
        data.session.id !== scope.sessionId ||
        (data.project?.id ?? null) !== projectId
      )
        throw new ApiError('SESSION_TRANSCRIPT_UNAVAILABLE', 404);
      return data;
    },
  });
  const hydrated = useMemo(() => {
    if (
      !window ||
      !metadata.data ||
      !isSameTranscriptScope(window.scope, metadata.data.scope) ||
      !metadata.data.companions.length
    )
      return window;
    const ids = new Set(input?.partMessageIds);
    const companions = metadata.data.companions.filter(
      (e) => e.kind === 'message' && ids.has(e.messageId) && e.revision <= window.watermark,
    );
    return {
      ...window,
      entries: [...window.entries, ...companions].sort((a, b) => a.position - b.position),
    };
  }, [window, input, metadata.data]);
  const bodyReader = useWindowText(hydrated);
  const { texts } = bodyReader;
  const { loadOlder, loadNewer, refreshTail, locate, hasOlder, hasNewer } = query;
  const data = useMemo(() => {
    if (
      !hydrated ||
      !window ||
      !metadata.data ||
      (metadata.error instanceof ApiError &&
        [403, 404, 409, 410].includes(metadata.error.status)) ||
      !isSameTranscriptScope(window.scope, metadata.data.scope)
    )
      return;
    const snapshot = adaptTranscript(hydrated, metadata.data, texts);
    return bindTranscriptWindow(snapshot, window.scope, {
      loadOlder,
      loadNewer,
      refreshTail,
      locate,
      hasOlder,
      hasNewer,
    });
  }, [
    hydrated,
    window,
    metadata.data,
    metadata.error,
    texts,
    loadOlder,
    loadNewer,
    refreshTail,
    locate,
    hasOlder,
    hasNewer,
  ]);
  const error = query.error ?? metadata.error;
  useEffect(() => {
    if (!sessionId || !enabled || !visible) return;
    if (metadata.error instanceof ApiError && metadata.error.status === 410)
      wakeTranscript(client, sessionId, true);
    if (error instanceof ApiError && [403, 404].includes(error.status))
      clearTranscriptReceipts(client, { sessionId, projectId });
  }, [client, sessionId, projectId, error, enabled, visible, metadata.error]);
  if (!enabled) return { ...legacy, bodyReader: undefined };
  return {
    bodyReader,
    data,
    error,
    isError: !!error && !data,
    refetch: async () => {
      if (!visible) return;
      if (metadata.error) await metadata.refetch();
      if (sessionId) wakeTranscript(client, sessionId);
      await query.refetch();
    },
  };
}
