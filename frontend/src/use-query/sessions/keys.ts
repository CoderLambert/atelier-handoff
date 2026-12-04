/**
 * @file 定义会话快照与写操作的查询键。
 * @implementation 按会话隔离快照和写操作，以会话、运行和修订共同标识方案正文。
 * @updated 2026-11-30T04:01:45+08:00
 */
export const sessionKeys = {
  snapshot: (id?: string) => ['snapshot', id] as const,
  sendMessage: ['sessions', 'send-message'] as const,
  updateDraft: ['sessions', 'update-draft'] as const,
  startPlan: (id: string) => ['sessions', id, 'commands', 'plan'] as const,
  compact: (id: string) => ['sessions', id, 'commands', 'compact'] as const,
  decidePlan: (id: string) => ['sessions', id, 'commands', 'plan', 'decide'] as const,
  planMode: (id: string) => ['sessions', id, 'commands', 'plan', 'mode'] as const,
  planRevision: (id: string, runId: string, revision: string) =>
    ['sessions', id, 'commands', 'plan', runId, 'revisions', revision] as const,
  messageQueue: (id: string) => ['sessions', id, 'message-queue'] as const,
  withdrawMessage: (id: string) => ['sessions', id, 'message-queue', 'withdraw'] as const,
  resumeQueue: (id: string) => ['sessions', id, 'message-queue', 'resume'] as const,
};
