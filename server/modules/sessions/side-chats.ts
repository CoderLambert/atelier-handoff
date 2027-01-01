/**
 * @file 实现侧聊创建、冻结上下文、模式切换和转正。
 * @implementation 在 SQLite 事务内核对归属与幂等性，首次打开可复用同一父会话的侧聊，否则校验模型路线、继承停用记忆选择并冻结上下文。
 * @updated 2027-01-01T01:04:00+08:00
 */
import { resolveConsumerRunScope, requireConsumerWorkspace } from '#server/modules/runs/index.js';
import type { DevelopmentCreate } from '#shared/git/git-workbench.js';
import type {
  CreateSideChat,
  SideChatInfo,
  SideChatMode,
  SideChatRecord,
} from '#shared/sessions/side-chat.js';
import { AppError, emptyDraft, now, type Session } from '#shared/types.js';
import { resolveEffectiveModelRoute, sideChatRouteKey } from '#server/modules/providers/index.js';
import { publicSession } from './forks.js';
import type { Store } from '#server/store.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { SessionOperations } from './operations.js';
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
  operations,
  worktrees,
  isShuttingDown,
}: {
  store: Pick<
    Store,
    | 'get'
    | 'gitWorktrees'
    | 'put'
    | 'transaction'
    | 'event'
    | 'sessionSnapshots'
    | 'sideChats'
    | 'projectSessionRefs'
    | 'repos'
  >;
  gateway: Pick<GatewayService, 'effectiveConfig' | 'magpie' | 'requireMagpieEnabled'>;
  operations: SessionOperations;
  worktrees: Pick<DevelopmentWorktrees, 'create' | 'sessionWorkspace'>;
  isShuttingDown(): boolean;
}) {
  function parent(id: string, projectId?: string) {
    const session = store.get('sessions', id);
    if (session.creatingFork || store.sideChats.get(id)?.promoted === false) throw notFound();
    const scope = resolveConsumerRunScope(store, id, projectId);
    if (scope.kind !== 'workspace') throw notFound();
    return { session, scope, project: store.get('projects', scope.projectId) };
  }

  function child(parentId: string, childId: string, includePromoted = false) {
    const chat = store.sideChats.get(childId);
    if (!chat || (!includePromoted && chat.promoted) || chat.parentSessionId !== parentId)
      throw notFound();
    const { project } = parent(parentId, chat.projectId);
    requireConsumerWorkspace(store, childId, project.id);
    return { chat, session: store.get('sessions', childId), project };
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

  function list(parentId: string, projectId?: string) {
    const { project } = parent(parentId, projectId);
    return store.sideChats.listThreads(parentId, project.id);
  }

  function create(parentId: string, input: CreateSideChat) {
    const { idempotencyKey: id } = input;
    return store.transaction(() => {
      assertWritable(parentId);
      assertWritable(id);
      const { session: source, project, scope } = parent(parentId, input.projectId);
      const replay = store.sideChats.get(id);
      if (replay) {
        if (
          replay.parentSessionId !== source.id ||
          replay.projectId !== project.id ||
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
      const defaults = gateway.effectiveConfig();
      const targetModel = source.draft.model ?? defaults.model;
      const resolved = resolveEffectiveModelRoute(defaults, {
        model: targetModel,
        magpieOrigin: gateway.magpie,
      });
      if (!resolved.ok) {
        if (resolved.code === 'MAGPIE_DISABLED') gateway.requireMagpieEnabled();
        throw new AppError(resolved.code, resolved.message, resolved.status);
      }
      const config = resolved.config;
      const route = sideChatRouteKey(config);
      if (!route)
        throw new AppError('SIDE_CHAT_ROUTE_UNAVAILABLE', '侧聊需要可验证的本机模型路线。', 409);
      const frozen = input.empty
        ? null
        : freezeSideChatContext(
            source,
            scope,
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
        projectId: project.id,
        status: 'active',
        title: '侧聊',
        ...(source.memoryDisabled ? { memoryDisabled: true } : {}),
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
      const { chat, session, project } = child(parentId, id, true);
      if (chat.promoted) return publicSession(session);
      assertIdle(id);
      store.sideChats.promote(id);
      store.projectSessionRefs.attach(project.id, session.id, session.createdAt);
      const promoted = store.put('sessions', { ...session, updatedAt: now() });
      store.event(`session-${id}`, id, 'session.updated', { parentSessionId: parentId });
      return publicSession(promoted);
    });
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
        workspace: await worktrees.sessionWorkspace(
          session,
          requireConsumerWorkspace(store, id, project.id),
        ),
      };
    });
  }

  return { list, create, update, promote, createWorktree };
}

export type SideChats = ReturnType<typeof createSideChats>;
