/**
 * @file 实现侧聊创建、冻结上下文、模式切换和转正。
 * @implementation 在 SQLite 事务内核对归属与幂等性，首次打开可复用同一父会话的侧聊，否则校验模型路线并冻结上下文。
 * @updated 2026-11-30T14:35:00+08:00
 */
import { channelAssistantProjectId } from '../../../shared/channels.js';
import type { DevelopmentCreate } from '../../../shared/git-workbench.js';
import type {
  CreateSideChat,
  SideChatInfo,
  SideChatMode,
  SideChatRecord,
} from '../../../shared/side-chat.js';
import { AppError, emptyDraft, now, type Session } from '../../../shared/types.js';
import { magpieModel } from '../../magpie-models.js';
import { publicSession } from '../../session-forks.js';
import type { Store } from '../../store.js';
import type { GatewayService } from '../gateway/service.js';
import type { DevelopmentWorktrees } from '../git/development-worktrees.js';
import type { SessionLifecycle } from './lifecycle.js';
import type { SessionOperations } from './operations.js';
import { sideChatRouteKey } from './side-chat-route.js';
import { emptySideChatSeed, freezeSideChatContext } from './side-question-context.js';

function thread(chat: SideChatRecord, session: Session): SideChatInfo {
  const { sessionId, parentSessionId, projectId, mode, createdAt, anchorMessageId, contextState } =
    chat;
  return {
    sessionId,
    parentSessionId,
    projectId,
    mode,
    createdAt,
    anchorMessageId,
    contextState,
    title: session.title,
  };
}

const notFound = () => new AppError('NOT_FOUND', '侧聊或来源会话不存在。', 404);

export function createSideChats({
  store,
  gateway,
  lifecycle,
  operations,
  worktrees,
  isShuttingDown,
}: {
  store: Pick<
    Store,
    | 'get'
    | 'put'
    | 'transaction'
    | 'event'
    | 'sessionSnapshots'
    | 'sideChats'
    | 'projectSessionRefs'
    | 'repos'
  >;
  gateway: Pick<GatewayService, 'effectiveConfig' | 'magpie' | 'requireMagpieEnabled'>;
  lifecycle: Pick<SessionLifecycle, 'remove'>;
  operations: SessionOperations;
  worktrees: Pick<DevelopmentWorktrees, 'create' | 'sessionWorkspace'>;
  isShuttingDown(): boolean;
}) {
  function parent(id: string) {
    const session = store.get('sessions', id);
    if (
      !session.projectId ||
      session.projectId === channelAssistantProjectId ||
      session.creatingFork ||
      store.sideChats.get(id)?.promoted === false
    )
      throw notFound();
    return { session, project: store.get('projects', session.projectId) };
  }

  function child(parentId: string, childId: string, includePromoted = false) {
    const { session: source, project } = parent(parentId);
    const chat = store.sideChats.get(childId);
    if (
      !chat ||
      (!includePromoted && chat.promoted) ||
      chat.parentSessionId !== source.id ||
      chat.projectId !== project.id
    )
      throw notFound();
    const session = store.get('sessions', childId);
    if (session.projectId !== source.projectId) throw notFound();
    return { chat, session, project };
  }

  function assertWritable(id: string) {
    if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
    operations.assertAvailable(id);
  }

  function assertIdle(id: string) {
    assertWritable(id);
    if (
      store.repos.runs.hasActiveBySession(id) ||
      store.repos.messageQueue.hasPending(id) ||
      store.repos.permissions.hasPendingBySession(id)
    )
      throw new AppError('RUN_ACTIVE', '请先处理侧聊中的活动运行、审批和待发消息。', 409);
  }

  function list(parentId: string) {
    const { project } = parent(parentId);
    return store.sideChats.listThreads(parentId, project.id);
  }

  function create(parentId: string, input: CreateSideChat) {
    const { idempotencyKey: id } = input;
    return store.transaction(() => {
      assertWritable(parentId);
      assertWritable(id);
      const { session: source, project } = parent(parentId);
      const replay = store.sideChats.get(id);
      if (replay) {
        if (
          replay.parentSessionId !== source.id ||
          replay.projectId !== source.projectId ||
          replay.empty !== Boolean(input.empty) ||
          replay.requestedAnchorMessageId !== (input.anchorMessageId ?? null)
        ) {
          throw new AppError('IDEMPOTENCY_CONFLICT', '侧聊编号已经用于其他创建请求。', 409);
        }
        return thread(replay, child(parentId, id, true).session);
      }
      try {
        store.get('sessions', id);
        throw new AppError('IDEMPOTENCY_CONFLICT', '侧聊编号已被会话使用。', 409);
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
      }
      if (source.status !== 'active')
        throw new AppError('SESSION_ARCHIVED', '请先恢复来源会话。', 409);
      if (input.reuseExisting) {
        const [existing] = store.sideChats.listThreads(parentId, project.id);
        if (existing) return existing;
      }
      const config = { ...gateway.effectiveConfig() };
      // Use the same model selection as the source composer (without copying its draft).
      if (source.draft.model) config.model = source.draft.model;
      if (magpieModel(config.model) !== undefined) {
        gateway.requireMagpieEnabled();
        config.gateway = gateway.magpie ?? '';
        config.managedGateway = false;
      }
      const route = sideChatRouteKey(config);
      if (!route)
        throw new AppError('SIDE_CHAT_ROUTE_UNAVAILABLE', '侧聊需要可验证的本机模型路线。', 409);
      const frozen = input.empty
        ? null
        : freezeSideChatContext(
            source,
            store.sessionSnapshots.readRecovery(source.id),
            (run) => sideChatRouteKey(run.config) === route,
            input.anchorMessageId,
            store.repos.attachments.hasVisibleBySession(source.id),
          );
      const seed = frozen?.seed ?? emptySideChatSeed();
      const hasContext = Boolean(seed.history.length || seed.toolReceipts.length);
      const createdAt = now();
      const session: Session = {
        id,
        projectId: source.projectId,
        status: 'active',
        title: '侧聊',
        sdkSessionId: null,
        createdAt,
        updatedAt: createdAt,
        draft: { ...emptyDraft(), ...(source.draft.model ? { model: config.model } : {}) },
      };
      const chat: SideChatRecord = {
        sessionId: id,
        parentSessionId: source.id,
        projectId: project.id,
        mode: 'discussion',
        createdAt,
        promoted: false,
        empty: Boolean(input.empty),
        requestedAnchorMessageId: input.anchorMessageId ?? null,
        anchorMessageId: frozen?.anchorMessageId ?? null,
        contextState: frozen?.contextLimited ? 'limited' : hasContext ? 'ready' : 'none',
        seed,
        routeKey: hasContext ? route : null,
      };
      store.put('sessions', session);
      store.sideChats.insert(chat);
      store.event(`session-${id}`, id, 'session.created', { parentSessionId: source.id });
      return thread(chat, session);
    });
  }

  function update(parentId: string, id: string, mode: SideChatMode) {
    return store.transaction(() => {
      assertWritable(parentId);
      const { chat, session } = child(parentId, id);
      assertIdle(id);
      if (chat.mode !== mode) {
        store.sideChats.setMode(id, mode);
        store.event(`session-${id}`, id, 'session.updated', { parentSessionId: parentId });
      }
      return thread({ ...chat, mode }, session);
    });
  }

  function promote(parentId: string, id: string) {
    return store.transaction(() => {
      assertWritable(parentId);
      const { chat, session } = child(parentId, id, true);
      if (chat.promoted) return publicSession(session);
      assertIdle(id);
      store.sideChats.promote(id);
      if (session.projectId) {
        store.projectSessionRefs.attach(session.projectId, session.id, session.createdAt);
      }
      const promoted = store.put('sessions', { ...session, updatedAt: now() });
      store.event(`session-${id}`, id, 'session.updated', { parentSessionId: parentId });
      return publicSession(promoted);
    });
  }

  function remove(parentId: string, id: string) {
    assertWritable(parentId);
    child(parentId, id);
    return lifecycle.remove(id);
  }

  function createWorktree(parentId: string, id: string, input: DevelopmentCreate) {
    assertWritable(parentId);
    const { chat, project } = child(parentId, id);
    assertIdle(id);
    if (chat.mode !== 'project' || input.mode !== 'linked')
      throw new AppError(
        'SIDE_CHAT_WORKTREE_UNAVAILABLE',
        '只有项目模式的侧聊可创建独立工作树。',
        409,
      );
    return operations.withConfiguration(id, async () => {
      const session = await worktrees.create(project, input, id);
      return {
        session: publicSession(session),
        workspace: await worktrees.sessionWorkspace(session),
      };
    });
  }

  return { list, create, update, promote, remove, createWorktree };
}

export type SideChats = ReturnType<typeof createSideChats>;
