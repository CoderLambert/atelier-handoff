import type { QueryClient } from '@tanstack/react-query';
import { sessionDeletionPreviewSchema, type SessionDeletionStatus } from '@shared/session-deletion';
import { workspaceSessionId } from '@shared/workspace-location';
import type { Bootstrap, Snapshot } from '@/api/types';
import { channelKeys } from '@/use-query/channels/keys';
import { gitKeys } from '@/use-query/git/keys';
import { runKeys } from '@/use-query/runs/keys';
import { sessionKeys } from '@/use-query/sessions/keys';
import { refreshSideChatList, sideChatKeys } from '@/use-query/side-chats/keys';
import { keys } from '@/use-query/workspace/keys';
import { sessionDeletionKeys } from './keys';

export function applyAcceptedDeletion(
  client: QueryClient,
  sessionIds: readonly string[],
  parentId?: string,
  receipt?: SessionDeletionStatus,
) {
  const deleted = new Set(sessionIds);
  if (receipt) {
    client.setQueryData<SessionDeletionStatus>(
      sessionDeletionKeys.status(receipt.operationId),
      (current) =>
        current?.state === 'completed' ||
        (current?.state === 'retrying' && receipt.state === 'pending')
          ? current
          : receipt,
    );
  }
  const bootstrapKey = { queryKey: keys.bootstrap, exact: true };
  // An older response must not restore a session that the server just accepted for deletion.
  void client.cancelQueries(bootstrapKey);
  const bootstrap = client.getQueryData<Bootstrap>(keys.bootstrap);
  const projects = new Set(
    bootstrap?.sessions
      .filter(({ id }) => deleted.has(id) || id === parentId)
      .map(({ projectId }) => projectId),
  );
  if (bootstrap) {
    const last = bootstrap.workspaceLastSession;
    const path = bootstrap.workspaceLocation;
    client.setQueryData<Bootstrap>(keys.bootstrap, {
      ...bootstrap,
      sessions: bootstrap.sessions.filter(({ id }) => !deleted.has(id)),
      runs: bootstrap.runs.filter(({ sessionId }) => !deleted.has(sessionId)),
      artifacts: bootstrap.artifacts.filter(({ sessionId }) => !deleted.has(sessionId)),
      workspaceLastSession: last && deleted.has(last) ? undefined : last,
      workspaceLocation: path && deleted.has(workspaceSessionId(path) ?? '') ? undefined : path,
    });
  }
  if (parentId && !deleted.has(parentId)) {
    void client.cancelQueries({ queryKey: sideChatKeys.list(parentId), exact: true });
    refreshSideChatList(client, parentId, (threads) =>
      threads.filter(({ sessionId }) => !deleted.has(sessionId)),
    );
  }
  for (const id of deleted) {
    const snapshotKey = sessionKeys.snapshot(id);
    const snapshot = client.getQueryData<Snapshot>(snapshotKey);
    if (snapshot?.session.projectId) projects.add(snapshot.session.projectId);
    for (const { id: runId } of snapshot?.runs ?? [])
      client.removeQueries({ queryKey: runKeys.trace(runId), exact: true });
    client.removeQueries({ queryKey: snapshotKey, exact: true });
    client.removeQueries({ queryKey: [...keys.sessions, id] });
    client.removeQueries({ queryKey: sideChatKeys.list(id), exact: true });
  }
  void client.invalidateQueries({
    queryKey: sessionDeletionKeys.previews,
    predicate: ({ queryKey, state }) => {
      const [, id, parent] = queryKey;
      return (
        (typeof id === 'string' && deleted.has(id)) ||
        (typeof parent === 'string' && deleted.has(parent)) ||
        sessionDeletionPreviewSchema
          .safeParse(state.data)
          .data?.sessionIds.some((id) => deleted.has(id)) === true
      );
    },
  });
  void client.invalidateQueries(bootstrapKey);
  for (const queryKey of [keys.runs, keys.artifacts, keys.schedules, channelKeys.all])
    void client.invalidateQueries({ queryKey });
  for (const id of projects) if (id) void client.invalidateQueries({ queryKey: gitKeys.live(id) });
}
