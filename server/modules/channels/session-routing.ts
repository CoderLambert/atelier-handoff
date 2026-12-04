/**
 * @file 管理已配对聊天的独立会话与显式项目会话关联。
 * @implementation 持久化版本化路由及模式，校验配对与私聊授权，切换或解绑时按路由停止旧运行。
 * @updated 2026-12-02T23:32:00-06:00
 */
import { randomUUID } from 'node:crypto';
import {
  applyChannelExecutionModeToDraft,
  canConfigurePrivateTelegramMode,
  channelAssistantProjectId,
  channelModeRequiresPrivateChat,
  type ChannelExecutionMode,
  type ChannelActivity,
  type ChannelId,
  type ChannelSessionMapping,
  type ChannelSessionMessage,
  type ChannelSessionResolve,
  type ChannelSessionTarget,
} from '#shared/channels/channels.js';
import { z } from 'zod';
import { resolveRunScope, runScopeSchema, type RunScope } from '#shared/run/scope.js';
import { AppError, now, type Session } from '#shared/types.js';
import type { AgentProfiles } from '#server/infra/agent/profiles.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import type { Store } from '#server/store.js';
import type { RunControls } from '#server/modules/runs/index.js';
import type { StartRun } from '#server/modules/runs/index.js';
import { assertNativeExecution } from '#server/modules/runs/index.js';
import type { SessionLifecycle } from '#server/modules/sessions/index.js';
import {
  activeChannelSession,
  channelProject,
  currentChannelRouteSession,
  isChannelSessionInTarget,
  type ChannelRouteTarget,
} from './route-session.js';

const queueScopeSchema = z.object({ intent: z.object({ runScope: runScopeSchema }) });

function matchesActivityScope(scope: RunScope, projectId: string | null) {
  return scope.kind === 'workspace' ? scope.projectId === projectId : projectId === null;
}

function queuedInActivityScope(data: string, projectId: string | null) {
  try {
    const parsed = queueScopeSchema.safeParse(JSON.parse(data));
    return parsed.success && matchesActivityScope(parsed.data.intent.runScope, projectId);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return false;
  }
}

export function createChannelSessionRouting(
  store: Store,
  lifecycle: Pick<SessionLifecycle, 'create'>,
  createRun: StartRun,
  {
    nativeExecution,
    agents,
    stopRun,
  }: {
    nativeExecution: boolean;
    agents: Pick<AgentProfiles, 'requireReady'>;
    stopRun: RunControls['stop'];
  },
) {
  function current(channel: ChannelId, chatId: string) {
    const route = store.channels.getSession(channel, chatId);
    return route?.routeRevision ? route : undefined;
  }

  function stopPriorRun(route: ChannelSessionMapping | undefined) {
    if (!route || store.sideChats.isHidden(route.atelierSessionId)) return;
    const run = store.repos.runs.findActiveBySession(route.atelierSessionId);
    if (run?.channelRouteRevision === route.routeRevision) stopRun(run);
  }

  function requireBinding(channel: ChannelId, chatId: string, bindingId?: string) {
    const binding = store.channels.findBinding(channel, chatId);
    if (!binding || (bindingId !== undefined && binding.id !== bindingId))
      throw new AppError('CHANNEL_BINDING_CHANGED', '配对已变化，请重新配对后再试。', 409);
    return binding;
  }

  function activeSession(id: string): Session | undefined {
    return activeChannelSession(store, id);
  }

  function requireSession(id: string) {
    const session = activeSession(id);
    if (!session)
      throw new AppError(
        'CHANNEL_SESSION_UNAVAILABLE',
        '关联会话已归档或删除，请在桌面端重新选择。',
        409,
      );
    return session;
  }

  const assistantTarget = { targetKind: 'assistant', projectId: null } as const;

  function availableAssistant(id: string | null | undefined) {
    const session = id ? activeSession(id) : undefined;
    return session && isChannelSessionInTarget(store, session, assistantTarget)
      ? session
      : undefined;
  }

  function requireTarget(session: Session, target: ChannelRouteTarget) {
    if (!isChannelSessionInTarget(store, session, target))
      throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重新选择。', 409);
    return session;
  }

  async function change(
    input: Pick<ChannelSessionTarget, 'channel' | 'chatId' | 'bindingId'>,
    previous: ChannelSessionMapping | undefined,
    target: ChannelRouteTarget,
    executionMode: ChannelExecutionMode,
    existing?: Session,
    syncSessionDraft = false,
  ): Promise<ChannelSessionMapping> {
    const { channel, chatId, bindingId } = input;
    const binding = requireBinding(channel, chatId, bindingId);
    if (channelModeRequiresPrivateChat(executionMode) && !canConfigurePrivateTelegramMode(chatId))
      throw new AppError('CHANNEL_PRIVATE_REQUIRED', '此模式仅可用于已配对的 Telegram 私聊。', 403);
    const project =
      target.targetKind === 'project' ? store.get('projects', target.projectId) : null;
    let saved: ChannelSessionMapping | undefined;
    let draftSyncedSessionId: string | undefined;
    const persist = ({ id }: Session) => {
      requireBinding(channel, chatId, bindingId);
      const latest = current(channel, chatId);
      if (latest?.routeRevision !== previous?.routeRevision)
        throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重试。', 409);
      const session = requireTarget(requireSession(id), target);
      if (executionMode === 'native') assertNativeExecution(nativeExecution, session, 'edit');
      if (
        executionMode !== 'readonly' &&
        project &&
        session.agentRevisionId &&
        agents.requireReady(project.id, session.agentRevisionId).config.mode === 'readonly'
      )
        throw new AppError('AGENT_MODE_DENIED', '此智能体只允许只读运行。', 403);
      if (previous && channel === 'telegram')
        store.repos.telegram.batches.cancelRoute(chatId, previous.routeRevision);
      const mapping = {
        channel,
        chatId,
        atelierSessionId: session.id,
        updatedAt: now(),
        routeRevision: randomUUID(),
      };
      if (project && syncSessionDraft) {
        const nextDraft = applyChannelExecutionModeToDraft(session.draft, executionMode);
        if (
          nextDraft.mode !== session.draft.mode ||
          nextDraft.executionPreference !== session.draft.executionPreference ||
          nextDraft.approvalMode !== session.draft.approvalMode
        ) {
          store.update('sessions', session.id, { draft: nextDraft });
          draftSyncedSessionId = session.id;
        }
      }
      saved = store.channels.upsertSession(
        project
          ? {
              ...mapping,
              targetKind: 'project',
              projectId: project.id,
              workspacePath: project.path,
              executionMode,
              assistantSessionId: availableAssistant(latest?.assistantSessionId)?.id ?? null,
            }
          : {
              ...mapping,
              ...assistantTarget,
              workspacePath: '',
              executionMode: 'readonly',
              assistantSessionId: session.id,
            },
      );
      return saved;
    };
    if (existing) {
      if (project) await resolveProjectPath(project.path, '', { directory: true });
      store.transaction(() => persist(existing));
    } else {
      await lifecycle.create(
        { projectId: target.projectId, title: `Telegram · ${binding.label || chatId}` },
        persist,
      );
    }
    if (!saved) throw new Error('Channel session route was not saved.');
    const route: ChannelSessionMapping = saved;
    stopPriorRun(previous);
    if (draftSyncedSessionId)
      store.event('session-' + draftSyncedSessionId, draftSyncedSessionId, 'session.updated', {});
    store.event('channel-' + bindingId, '', 'channel.session.changed', { channel });
    return route;
  }

  function visibleRoute(route: ChannelSessionMapping | undefined) {
    if (!route || store.sideChats.isHidden(route.atelierSessionId)) return undefined;
    return route.assistantSessionId && !availableAssistant(route.assistantSessionId)
      ? { ...route, assistantSessionId: null }
      : route;
  }

  return {
    get: (channel: ChannelId, chatId: string) => visibleRoute(current(channel, chatId)),
    isCurrentTarget({ channel, chatId, routeRevision, atelierSessionId }: ChannelSessionMapping) {
      const route = current(channel, chatId);
      return (
        route?.routeRevision === routeRevision &&
        route.atelierSessionId === atelierSessionId &&
        Boolean(currentChannelRouteSession(store, route))
      );
    },
    activity({
      channel,
      chatId,
      bindingId,
    }: Pick<ChannelSessionResolve, 'channel' | 'chatId' | 'bindingId'>): ChannelActivity {
      return store.readTransaction(() => {
        requireBinding(channel, chatId, bindingId);
        const route = visibleRoute(current(channel, chatId));
        const currentSession = route && currentChannelRouteSession(store, route);
        const project = route?.targetKind === 'project' ? route.projectId : null;
        const sessionIds = currentSession
          ? project
            ? store.projectSessionRefs.listSessionIdsByProject(project)
            : [currentSession.id]
          : [];
        const sessions = new Map(
          sessionIds.flatMap((id) => {
            const session = activeSession(id);
            return session && route && isChannelSessionInTarget(store, session, route)
              ? [[session.id, session.title] as const]
              : [];
          }),
        );
        const runs = store.repos.runs.listActive().flatMap((run) => {
          const { id, sessionId, status } = run;
          const sessionTitle = sessions.get(sessionId);
          return sessionTitle !== undefined &&
            matchesActivityScope(resolveRunScope(run), project) &&
            (status === 'running' ||
              status === 'queued' ||
              status === 'awaiting_permission' ||
              status === 'stopping')
            ? [{ id, sessionTitle, status }]
            : [];
        });
        const runIds = new Set(runs.map(({ id }) => id));
        const queuedMessages = [...sessions.keys()].flatMap((id) =>
          store.repos.messageQueue
            .listBySession(id)
            .filter(({ data }) => queuedInActivityScope(data, project)),
        );
        const paused = queuedMessages.filter((item) => item.paused || item.error).length;
        const botId = store.channels.telegramSetting('bot');
        const deliveryUncertain =
          botId && route
            ? store.repos.telegram.countDeliveryUncertain(
                botId,
                chatId,
                bindingId,
                route.routeRevision,
              )
            : 0;
        return {
          projectName: project ? (channelProject(store, project)?.name ?? null) : null,
          executionMode: route?.targetKind === 'project' ? route.executionMode : null,
          sessionId: currentSession?.id ?? null,
          running: runs.filter(({ status }) => status !== 'queued').length,
          queued: runs.filter(({ status }) => status === 'queued').length + queuedMessages.length,
          ...(paused ? { paused } : {}),
          ...(deliveryUncertain ? { deliveryUncertain } : {}),
          approvals: store.repos.permissions.listPending().filter(({ runId }) => runIds.has(runId))
            .length,
          activeRuns: runs.slice(-8).reverse(),
        };
      });
    },
    list(channel: ChannelId) {
      return store.channels.listSessions(channel).flatMap((route) => {
        const visible = route.routeRevision ? visibleRoute(route) : undefined;
        return visible ? [visible] : [];
      });
    },
    unbind(channel: ChannelId, chatId: string) {
      const previous = current(channel, chatId);
      const deleted = store.transaction(() => {
        const binding = store.channels.findBinding(channel, chatId);
        if (binding) store.channels.setMobileApprovalRevision(binding.id);
        if (previous && channel === 'telegram')
          store.repos.telegram.batches.cancelRoute(chatId, previous.routeRevision);
        store.channels.deleteSession(channel, chatId);
        return store.channels.deleteBinding(channel, chatId);
      });
      stopPriorRun(previous);
      if (deleted) store.event('channel-' + channel, '', 'channel.session.changed', { channel });
      return deleted;
    },
    async resolve(input: ChannelSessionResolve): Promise<ChannelSessionMapping> {
      const { channel, chatId, bindingId, fresh } = input;
      requireBinding(channel, chatId, bindingId);
      const previous = current(channel, chatId);
      if (previous) {
        const route = visibleRoute(previous);
        if (route && !fresh && currentChannelRouteSession(store, previous)) return route;
        if (previous.targetKind === 'project') {
          const prior = requireTarget(requireSession(previous.atelierSessionId), previous);
          if (fresh && (prior.agentRevisionId || store.gitWorktrees.forSession(prior.id)))
            throw new AppError(
              'CHANNEL_NEW_SCOPE',
              '此会话绑定了智能体或独立工作树，请在桌面端选择新的会话。',
              409,
            );
        }
      }
      try {
        return await change(
          input,
          previous,
          previous ?? assistantTarget,
          previous?.executionMode ?? 'readonly',
        );
      } catch (error) {
        requireBinding(channel, chatId, bindingId);
        const latest = visibleRoute(current(channel, chatId));
        if (
          !fresh &&
          (!previous || previous.targetKind === 'assistant') &&
          latest?.targetKind === 'assistant' &&
          currentChannelRouteSession(store, latest) &&
          error instanceof AppError &&
          error.code === 'CHANNEL_ROUTE_CHANGED'
        )
          return latest;
        throw error;
      }
    },
    set(input: ChannelSessionTarget) {
      const { channel, chatId, bindingId, target } = input;
      requireBinding(channel, chatId, bindingId);
      const previous = current(channel, chatId);
      const visible = visibleRoute(previous);
      if ((visible?.routeRevision ?? null) !== input.expectedRevision)
        throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重新打开设置。', 409);
      if (target.kind === 'assistant') {
        const existing = availableAssistant(previous?.assistantSessionId);
        if (existing?.id === visible?.atelierSessionId && visible?.targetKind === 'assistant')
          return visible;
        return change(input, previous, assistantTarget, 'readonly', existing);
      }
      const existing = target.kind === 'session' ? requireSession(target.sessionId) : undefined;
      const refs = existing ? store.projectSessionRefs.listProjectIdsBySession(existing.id) : [];
      const projectId = target.projectId ?? (refs.length === 1 ? refs[0] : undefined);
      if (!projectId || projectId === channelAssistantProjectId)
        throw new AppError('CHANNEL_PROJECT_REQUIRED', '请选择用户项目或其现有会话。', 400);
      const scope = { targetKind: 'project', projectId } as const;
      if (existing) requireTarget(existing, scope);
      const retained =
        existing &&
        visible?.targetKind === 'project' &&
        visible.projectId === projectId &&
        visible.atelierSessionId === existing.id
          ? visible
          : undefined;
      const executionMode = input.executionMode ?? retained?.executionMode ?? 'edit';
      if (retained?.executionMode === executionMode) return retained;
      return change(input, previous, scope, executionMode, existing, Boolean(input.executionMode));
    },
    stop(input: Pick<ChannelSessionResolve, 'channel' | 'chatId' | 'bindingId'>) {
      requireBinding(input.channel, input.chatId, input.bindingId);
      const route = current(input.channel, input.chatId);
      if (!route || !currentChannelRouteSession(store, route)) return false;
      const run = store.repos.runs.findActiveBySession(route.atelierSessionId);
      if (!run || (run.channelRouteRevision && run.channelRouteRevision !== route.routeRevision))
        return false;
      stopRun(run);
      return true;
    },
    send(input: ChannelSessionMessage, verifyTransport?: () => void, sourceId?: string) {
      const { channel, chatId, routeRevision, privateChat, text, idempotencyKey } = input;
      verifyTransport?.();
      const requireRoute = () => {
        const route = current(channel, chatId);
        if (!route || route.routeRevision !== routeRevision)
          throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重新发送。', 409);
        requireBinding(channel, chatId);
        return route;
      };
      const route = requireRoute();
      const binding = requireBinding(channel, chatId);
      const session = requireTarget(requireSession(route.atelierSessionId), route);
      const mode = route.executionMode;
      if (
        channelModeRequiresPrivateChat(mode) &&
        (!privateChat || !canConfigurePrivateTelegramMode(chatId))
      )
        throw new AppError(
          'CHANNEL_PRIVATE_REQUIRED',
          '此模式仅可用于已配对的 Telegram 私聊。',
          403,
        );
      const attachmentIds: string[] = [];
      const cleanedText = text
        .replace(/\[telegram-attachment:([a-f0-9-]{36})\]/giu, (_m, id: string) => {
          attachmentIds.push(id);
          return '';
        })
        .trim();
      return createRun(
        session.id,
        {
          text: cleanedText || text,
          ...(attachmentIds.length ? { attachmentIds } : {}),
          idempotencyKey,
          mode: mode === 'readonly' ? 'readonly' : 'edit',
          executionPreference: mode === 'native' ? 'native-v1' : 'project-v1',
          ...(mode === 'automatic' ? { approvalMode: 'automatic' } : {}),
        },
        null,
        undefined,
        {
          channelRoute: { channel, chatId, bindingId: binding.id, routeRevision, sourceId },
          validateChannelAdmission: verifyTransport,
        },
      );
    },
  };
}
