/**
 * @file 管理会话创建、归档、恢复、智能体升级和删除。
 * @implementation 在事务中按项目与草稿来源复用新会话编号。归档、恢复和删除时复核资源占用并提交状态及清理记录。
 * @updated 2026-11-30T14:20:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { channelAssistantProjectId } from '../../../shared/channels.js';
import type { GitRestoreRequest } from '../../../shared/git-workbench.js';
import { AppError, emptyDraft, now, type Session } from '../../../shared/types.js';
import type { AgentProfiles } from '../../agent-profiles.js';
import type { FileRecords } from '../../artifacts.js';
import { resolveProjectPath } from '../../files.js';
import type { MessageQueue } from '../../message-queue.js';
import { publicSession, type SessionForks } from '../../session-forks.js';
import type { Store } from '../../store.js';
import type { DevelopmentWorktrees } from '../git/development-worktrees.js';
import { assertNativeExecution } from '../runs/execution-policy.js';
import type { TerminalManager } from '../terminal/manager.js';
import type { SessionOperations } from './operations.js';

interface SessionLifecycleOptions {
  store: Pick<
    Store,
    | 'get'
    | 'list'
    | 'put'
    | 'update'
    | 'delete'
    | 'transaction'
    | 'event'
    | 'gitWorktrees'
    | 'sessionEvents'
    | 'runReceipts'
    | 'sideChats'
    | 'projectSessionRefs'
    | 'repos'
  >;
  worktrees: Pick<
    DevelopmentWorktrees,
    'archive' | 'assertUnlocked' | 'resolveSession' | 'restore' | 'sessionWorkspace'
  >;
  files: Pick<FileRecords, 'deleteSessionFiles'>;
  agents: Pick<AgentProfiles, 'requireReady' | 'revision' | 'card'>;
  terminals: Pick<TerminalManager, 'assertSessionIdle' | 'disposeSession'>;
  forks: Pick<SessionForks, 'usingSource' | 'create'>;
  messageQueue: Pick<MessageQueue, 'hasPending'>;
  operations: SessionOperations;
  data: string;
  nativeExecution: boolean;
  sameSessionRunning(id: string): boolean;
  isShuttingDown(): boolean;
  onSessionArchived?(id: string): void;
  onSessionDeleted?(id: string): void;
}

export function createSessionLifecycle({
  store,
  worktrees,
  files,
  agents,
  terminals,
  forks,
  messageQueue,
  operations,
  data,
  nativeExecution,
  sameSessionRunning,
  isShuttingDown,
  onSessionArchived,
  onSessionDeleted,
}: SessionLifecycleOptions) {
  async function create(
    input: {
      projectId?: string | null;
      agentRevisionId?: string;
      title?: string;
      origin?: 'schedule';
      draftId?: string;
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
    if (!store.get('sessions', id).projectId)
      throw new AppError('FORK_UNAVAILABLE', '无项目会话不能创建分支。', 409);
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
    if (!current.projectId)
      throw new AppError('WORKTREE_UNAVAILABLE', '无项目会话不支持工作树恢复。', 409);
    if (store.sideChats.get(current.id)?.promoted === false)
      throw new AppError('SIDE_CHAT_WORKTREE_UNAVAILABLE', '请通过侧聊管理独立工作树。', 409);
    const session = await worktrees.restore(current, input);
    return {
      session: publicSession(session),
      workspace: await worktrees.sessionWorkspace(session),
    };
  }

  async function update(id: string, update: Partial<Pick<Session, 'title' | 'status' | 'draft'>>) {
    operations.assertAvailable(id);
    const prior = store.get('sessions', id);
    if (update.status && store.sideChats.get(id)?.promoted === false)
      throw new AppError('SIDE_CHAT_STATUS_UNAVAILABLE', '未转正的侧聊不能归档或恢复。', 409);
    if (update.status === 'archived') terminals.assertSessionIdle(id);
    if (!prior.projectId && update.draft) {
      if (
        update.draft.mode !== 'readonly' ||
        update.draft.executionPreference === 'native-v1' ||
        update.draft.approvalMode === 'automatic' ||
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
    if (update.status === 'active' && store.gitWorktrees.forSession(id)) {
      const path = await worktrees.resolveSession(prior);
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
      updatedAt: update.title || update.status ? now() : prior.updatedAt,
    });
    const workspace = !session.projectId
      ? undefined
      : update.status === 'archived'
        ? await worktrees.archive(session)
        : update.status === 'active'
          ? await worktrees.sessionWorkspace(session)
          : undefined;
    if (update.status === 'archived') onSessionArchived?.(id);
    if (!update.draft) store.event('session-' + id, id, 'session.updated', {});
    return { session: publicSession(session), ...(workspace ? { workspace } : {}) };
  }

  function assertRemovable(id: string) {
    operations.assertAvailable(id);
    terminals.assertSessionIdle(id);
    if (
      sameSessionRunning(id) ||
      messageQueue.hasPending(id) ||
      store.repos.permissions.hasPendingBySession(id)
    )
      throw new AppError('RUN_ACTIVE', '请先处理活动运行、审批和待处理消息再删除会话。', 409);
    if (forks.usingSource(id))
      throw new AppError('FORK_ACTIVE', '请等分支创建结束再删除来源会话。', 409);
    if (operations.isUploading(id))
      throw new AppError('ATTACHMENT_UPLOAD_ACTIVE', '请等附件上传结束再删除会话。', 409);
  }

  async function remove(id: string, confirmedChildren?: readonly string[]) {
    const source = store.get('sessions', id);
    const ownSideChat = store.sideChats.get(id);
    const children = store.sideChats.listChildSessionIds(id);
    if (confirmedChildren) {
      const confirmed = new Set(confirmedChildren);
      if (children.length !== confirmed.size || children.some((child) => !confirmed.has(child)))
        throw new AppError('SIDE_CHAT_DELETE_CHANGED', '侧聊列表已变化，请重新确认删除。', 409);
    }
    for (const childId of children) {
      if (store.get('sessions', childId).projectId !== source.projectId)
        throw new AppError('CONTEXT_DENIED', '侧聊不属于来源项目。', 409);
    }
    const ids = [id, ...children];
    // Check and lock the entire deletion set without yielding. A child may receive a new
    // queue item or worktree request after the first await otherwise.
    for (const target of ids) assertRemovable(target);
    const targets = new Set(ids);
    await operations.withDeletion(ids, async () => {
      for (const target of ids) {
        await terminals.disposeSession(target);
        await files.deleteSessionFiles(target);
        await rm(join(data, 'sdk', target), { recursive: true, force: true });
      }
      store.transaction(() => {
        for (const table of [
          'runs',
          'messages',
          'tools',
          'permissions',
          'artifacts',
          'attachments',
        ] as const) {
          for (const item of store.list(table)) {
            if (targets.has(item.sessionId)) store.delete(table, item.id);
          }
        }
        for (const target of ids) {
          store.delete('sessions', target);
          store.sessionEvents.deleteForSession(target);
          store.repos.messageQueue.deleteForSession(target);
          store.runReceipts.deleteForSession(target);
          const parentSessionId = target === id ? ownSideChat?.parentSessionId : id;
          store.event('deleted-' + target, '', 'session.deleted', {
            sessionId: target,
            ...(parentSessionId ? { parentSessionId } : {}),
          });
        }
      });
      for (const target of ids) onSessionDeleted?.(target);
    });
  }

  return { create, fork, upgradeAgent, restore, update, remove };
}

export type SessionLifecycle = ReturnType<typeof createSessionLifecycle>;
