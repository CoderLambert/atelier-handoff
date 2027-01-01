/**
 * @file 管理会话创建、归档、恢复、智能体升级和删除。
 * @implementation 按项目、草稿来源及创建时的记忆选择幂等创建，归档、恢复和删除时复核资源占用和清理记录。
 * @updated 2027-01-01T20:10:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import type { GitRestoreRequest } from '#shared/git/git-workbench.js';
import { AppError, emptyDraft, now, type Session } from '#shared/types.js';
import type { AgentProfiles } from '#server/infra/agent/profiles.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import type { MessageQueue } from '#server/modules/runs/index.js';
import { publicSession, type SessionForks } from './forks.js';
import type { Store } from '#server/store.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import { requireConsumerWorkspace, assertNativeExecution } from '#server/modules/runs/index.js';
import type { TerminalManager } from '#server/modules/terminal/index.js';
import type { SessionOperations } from './operations.js';

interface SessionLifecycleOptions {
  store: Pick<
    Store,
    | 'get'
    | 'list'
    | 'put'
    | 'update'
    | 'transaction'
    | 'event'
    | 'gitWorktrees'
    | 'sideChats'
    | 'projectSessionRefs'
    | 'repos'
  >;
  worktrees: Pick<
    DevelopmentWorktrees,
    'archive' | 'assertUnlocked' | 'resolveSession' | 'restore' | 'sessionWorkspace'
  >;
  agents: Pick<AgentProfiles, 'requireReady' | 'revision' | 'card'>;
  terminals: Pick<TerminalManager, 'assertSessionIdle' | 'disposeSession'>;
  forks: Pick<SessionForks, 'usingSource' | 'create'>;
  messageQueue: Pick<MessageQueue, 'hasPending'>;
  operations: SessionOperations;
  nativeExecution: boolean;
  sameSessionRunning(id: string): boolean;
  isShuttingDown(): boolean;
  onSessionArchived?(id: string): void;
}

export function createSessionLifecycle({
  store,
  worktrees,
  agents,
  terminals,
  forks,
  messageQueue,
  operations,
  nativeExecution,
  sameSessionRunning,
  isShuttingDown,
  onSessionArchived,
}: SessionLifecycleOptions) {
  async function create(
    input: {
      projectId?: string | null;
      agentRevisionId?: string;
      title?: string;
      origin?: 'schedule';
      draftId?: string;
      memoryDisabled?: true;
    },
    persist?: (session: Session) => void,
  ) {
    const targetProjectId = input.projectId ?? null;
    if (!targetProjectId && input.agentRevisionId)
      throw new AppError('AGENT_PROJECT_REQUIRED', '无项目会话不能绑定项目智能体。', 400);
    const project = targetProjectId ? store.get('projects', targetProjectId) : null;
    if (project) await resolveProjectPath(project.path, '', { directory: true });
    const session: Session = {
      id: input.draftId ?? randomUUID(),
      ...(input.memoryDisabled ? { memoryDisabled: true } : {}),
      ...(input.draftId ? { createdFromDraft: true } : {}),
      projectId: project ? project.id : null,
      title: input.title?.trim() || '新会话',
      ...(input.origin ? { origin: input.origin } : {}),
      status: 'active',
      sdkSessionId: null,
      createdAt: now(),
      updatedAt: now(),
      draft:
        project &&
        nativeExecution &&
        !input.agentRevisionId &&
        project.id !== channelAssistantProjectId
          ? { ...emptyDraft(), mode: 'edit', executionPreference: 'native-v1' }
          : emptyDraft(),
      ...(input.agentRevisionId ? { agentRevisionId: input.agentRevisionId } : {}),
    };
    return store.transaction(() => {
      if (input.draftId) {
        let existing: Session | undefined;
        try {
          existing = store.get('sessions', input.draftId);
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
        }
        if (existing) {
          if (
            existing.projectId !== (project ? project.id : null) ||
            !existing.createdFromDraft ||
            existing.memoryDisabled !== input.memoryDisabled ||
            store.sideChats.get(existing.id)
          )
            throw new AppError('IDEMPOTENCY_CONFLICT', '草稿编号已被使用。', 409);
          return existing;
        }
      }
      if (project && input.agentRevisionId) agents.requireReady(project.id, input.agentRevisionId);
      store.put('sessions', session);
      if (project && project.id !== channelAssistantProjectId) {
        store.projectSessionRefs.attach(project.id, session.id, session.createdAt);
      }
      persist?.(session);
      store.event('session-' + session.id, session.id, 'session.created', {});
      return session;
    });
  }

  function fork(id: string, input: Parameters<SessionForks['create']>[1]) {
    if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
    operations.assertAvailable(id);
    if (store.sideChats.get(id))
      throw new AppError('SIDE_CHAT_FORK_UNAVAILABLE', '侧聊来源会话不能创建分支。', 409);
    return forks.create(id, input);
  }

  function upgradeAgent(id: string, revisionId: string) {
    const session = store.transaction(() => {
      const current = store.get('sessions', id);
      if (
        !current.projectId ||
        current.status !== 'active' ||
        operations.isDeleting(id) ||
        current.agentRevisionId !== revisionId ||
        store.list('runs').some((run) => run.sessionId === id) ||
        store.list('messages').some((message) => message.sessionId === id)
      )
        throw new AppError('AGENT_CHANGED', '只有尚未发送消息的会话可以升级智能体版本。', 409);
      const previous = agents.revision(current.projectId, revisionId);
      const latest = agents.card(current.projectId, previous.agentId);
      if (latest.revisionId === revisionId)
        throw new AppError('AGENT_CHANGED', '请先发布修复后的智能体版本。', 409);
      agents.requireReady(current.projectId, latest.revisionId);
      return store.update('sessions', id, {
        agentRevisionId: latest.revisionId,
        updatedAt: now(),
      });
    });
    store.event('session-' + id, id, 'session.updated', {});
    return publicSession(session);
  }

  async function restore(current: Session, input: GitRestoreRequest) {
    operations.assertAvailable(current.id);
    if (store.sideChats.get(current.id)?.promoted === false)
      throw new AppError('SIDE_CHAT_WORKTREE_UNAVAILABLE', '请通过侧聊管理独立工作树。', 409);
    const scope = requireConsumerWorkspace(store, current.id, input.projectId);
    const session = await operations.withConfiguration(current.id, () =>
      worktrees.restore(current, input, scope),
    );
    return {
      session: publicSession(session),
      workspace: await worktrees.sessionWorkspace(session, scope),
    };
  }

  async function update(id: string, update: Partial<Pick<Session, 'title' | 'status' | 'draft'>>) {
    operations.assertAvailable(id);
    const prior = store.get('sessions', id);
    if (update.status && store.sideChats.get(id)?.promoted === false)
      throw new AppError('SIDE_CHAT_STATUS_UNAVAILABLE', '未转正的侧聊不能归档或恢复。', 409);
    if (update.status === 'archived') terminals.assertSessionIdle(id);
    if (update.draft?.codexMode || update.draft?.codexAccess || update.draft?.codexEffort) {
      const draft = update.draft;
      if (
        store.repos.interop.binding(id)?.engine !== 'codex' ||
        draft.approvalMode ||
        draft.executionPreference === 'native-v1' ||
        draft.effort ||
        (draft.codexAccess &&
          draft.mode !== (draft.codexAccess === 'read-only' ? 'readonly' : 'edit'))
      )
        throw new AppError('ENGINE_UNSUPPORTED', '会话引擎与权限配置不匹配。', 409);
    }
    if (!prior.projectId && update.draft) {
      if (
        update.draft.mode !== 'readonly' ||
        update.draft.executionPreference === 'native-v1' ||
        Boolean(update.draft.approvalMode) ||
        update.draft.contextPaths.length > 0 ||
        update.draft.attachmentIds.length > 0 ||
        (update.draft.extensionSelections?.length ?? 0) > 0
      )
        throw new AppError('WORKSPACE_FREE_READONLY', '无项目会话仅支持只读文本草稿。', 403);
    }
    if (update.draft?.executionPreference === 'native-v1')
      assertNativeExecution(nativeExecution, prior, update.draft.mode, update.draft.approvalMode);
    if (
      update.status === 'archived' &&
      (sameSessionRunning(id) ||
        messageQueue.hasPending(id) ||
        forks.usingSource(id) ||
        store
          .list('permissions')
          .some((permission) => permission.sessionId === id && permission.status === 'pending'))
    )
      throw new AppError('RUN_ACTIVE', '请先处理活动运行、审批及待处理消息再归档。', 409);
    const scope =
      update.status && store.gitWorktrees.forSession(id)
        ? requireConsumerWorkspace(store, id)
        : undefined;
    if (update.status === 'active' && scope) {
      const path = await worktrees.resolveSession(prior, scope);
      worktrees.assertUnlocked(path);
      operations.assertAvailable(id);
    }
    if (update.draft)
      for (const attachmentId of update.draft.attachmentIds) {
        const a = store.get('attachments', attachmentId);
        if (a.sessionId !== id || a.removed)
          throw new AppError('CONTEXT_DENIED', '草稿附件不属于当前会话。', 403);
      }
    const session = store.update('sessions', id, {
      ...update,
      ...(update.draft &&
        prior.draft.codexOrigin && {
          draft: { ...update.draft, codexOrigin: prior.draft.codexOrigin },
        }),
      updatedAt: update.title || update.status ? now() : prior.updatedAt,
    });
    const workspace =
      update.status === 'archived'
        ? await worktrees.archive(session, scope)
        : update.status === 'active'
          ? await worktrees.sessionWorkspace(session, scope)
          : undefined;
    if (update.status === 'archived') onSessionArchived?.(id);
    const draftControlsChanged = Boolean(
      update.draft &&
      (update.draft.memoryPause !== prior.draft.memoryPause ||
        update.draft.codexAccess !== prior.draft.codexAccess ||
        update.draft.codexMode !== prior.draft.codexMode ||
        update.draft.codexEffort !== prior.draft.codexEffort ||
        update.draft.model !== prior.draft.model ||
        update.draft.effort !== prior.draft.effort ||
        update.draft.mode !== prior.draft.mode ||
        update.draft.executionPreference !== prior.draft.executionPreference ||
        update.draft.approvalMode !== prior.draft.approvalMode),
    );
    if (!update.draft || draftControlsChanged)
      store.event('session-' + id, id, 'session.updated', {});
    return { session: publicSession(session), ...(workspace ? { workspace } : {}) };
  }

  return { create, fork, upgradeAgent, restore, update };
}

export type SessionLifecycle = ReturnType<typeof createSessionLifecycle>;
