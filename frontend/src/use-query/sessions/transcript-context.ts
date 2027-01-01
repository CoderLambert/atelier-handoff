/**
 * @file 提供对话页窗口导航及按需读取的提问目录。
 * @implementation 将读取能力绑定到当前快照，旧端与其它会话无法取得该窗口的导航方法。
 * @updated 2027-01-01T13:27:00+08:00
 */
import { useIsFetching } from '@tanstack/react-query';
import { useQuestionPages } from './use-transcript-questions';
import type { Snapshot } from '@/api/types';
import type { TranscriptScope } from '@shared/sessions/performance/identity';
import { transcriptQueryKey, type useTranscriptQuery } from './transcript-query';

type Navigation = Pick<
  ReturnType<typeof useTranscriptQuery>,
  'loadOlder' | 'loadNewer' | 'refreshTail' | 'locate' | 'hasOlder' | 'hasNewer'
>;
const windows = new WeakMap<Snapshot, Navigation & { scope: TranscriptScope }>();
export function bindTranscriptWindow(
  snapshot: Snapshot,
  scope: TranscriptScope,
  query: Navigation,
) {
  const { loadOlder, loadNewer, refreshTail, locate, hasOlder, hasNewer } = query;
  windows.set(snapshot, { scope, loadOlder, loadNewer, refreshTail, locate, hasOlder, hasNewer });
  return snapshot;
}
export function useTranscriptWindow(snapshot: Snapshot) {
  const selected = windows.get(snapshot);
  const fetching = useIsFetching({
    queryKey: transcriptQueryKey(selected?.scope.sessionId, selected?.scope.projectId),
    exact: true,
  });
  return selected ? { ...selected, isFetching: fetching > 0 } : undefined;
}
export function useTranscriptQuestions(snapshot: Snapshot, enabled: boolean) {
  return useQuestionPages(windows.get(snapshot)?.scope, enabled);
}
