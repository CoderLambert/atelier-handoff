/**
 * @file 渲染可见非焦点分屏的实时会话正文。
 * @implementation 复用工作区的窗口化读取、共享事件通道和聊天时间线。在分屏边界绑定项目与会话，释放已卸载分屏的读取器。
 * @updated 2027-01-01T16:49:39+08:00
 */
import { lazy, memo, Suspense, type ReactNode } from 'react';
import type { Bootstrap } from '@/api/types';
import { TranscriptBodyContext } from '@/use-query/sessions/transcript-body-context';
import { useWorkspaceTranscript } from '@/use-query/sessions/use-workspace-transcript';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
import { WorkspaceEmptyFallback } from '@/app/workspace/workspace-empty-fallback';
import { scopedGridSnapshot } from './snapshot-scope';

const Conversation = lazy(() =>
  import('@features/chat').then(({ Conversation }) => ({ default: Conversation })),
);

const ignoreAction = () => {};

export const SessionGridTranscript = memo(function SessionGridTranscript({
  bootstrap,
  projectId,
  sessionId,
  loading,
}: {
  bootstrap: Bootstrap | undefined;
  projectId: string;
  sessionId: string;
  loading: ReactNode;
}) {
  const cache = useWorkspaceCache();
  const available = bootstrap?.sessions.some(
    (session) => session.id === sessionId && session.projectId === projectId,
  );
  const transcript = useWorkspaceTranscript(
    bootstrap,
    available ? sessionId : undefined,
    projectId,
    'visible',
  );
  const snapshot = scopedGridSnapshot(transcript.data, transcript.error, projectId, sessionId);

  if (!available || !snapshot) {
    return (
      <WorkspaceEmptyFallback
        isError={Boolean(bootstrap && !available) || Boolean(transcript.data || transcript.error)}
        error={transcript.error}
        isLoading
        loading={loading}
        onRetry={() => {
          if (available) void transcript.refetch();
          else void cache.invalidateBootstrap();
        }}
        onBindProject={ignoreAction}
      />
    );
  }
  return (
    <TranscriptBodyContext.Provider value={transcript.bodyReader}>
      <Suspense fallback={loading}>
        <Conversation
          key={JSON.stringify([projectId, sessionId])}
          snapshot={snapshot}
          preview
          submitting={false}
          onTrace={ignoreAction}
          onRetry={ignoreAction}
        />
      </Suspense>
    </TranscriptBodyContext.Provider>
  );
});
