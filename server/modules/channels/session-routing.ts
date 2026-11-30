/**
 * @file 管理已配对聊天的独立会话与显式项目会话关联。
 * @implementation 持久化版本化路由及模式，校验配对与私聊授权，切换或解绑时按路由停止旧运行。
 * @updated 2026-11-29T04:09:58+08:00
 */
import { randomUUID } from 'node:crypto';
import { mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import {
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
} from '../../../shared/channels.js';
import { AppError, now, type Session } from '../../../shared/types.js';
import type { AgentProfiles } from '../../agent-profiles.js';
import { resolveProjectPath } from '../../files.js';
import type { Store } from '../../store.js';
import type { RunControls } from '../runs/controls.js';
import type { StartRun } from '../runs/create-run.js';
import { assertNativeExecution } from '../runs/execution-policy.js';
import type { SessionLifecycle } from '../sessions/lifecycle.js';
import { activeChannelSession, isDetachedChannelTarget } from './route-session.js';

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

  async function ensureAssistantWorkspace() {
    const path = join(await realpath(store.directory), 'channel-assistant');
    await mkdir(path, { mode: 0o700 }).catch((error: unknown) => {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
    });
    await resolveProjectPath(path, '', { directory: true });
    if (!store.list('projects').some(({ id }) => id === channelAssistantProjectId)) {
      store.put('projects', {
        id: channelAssistantProjectId,
        name: 'Telegram',
        path,
        branch: '',
        available: true,
        createdAt: now(),
      });
    }
  }

  async function change(
    input: Pick<ChannelSessionTarget, 'channel' | 'chatId' | 'bindingId'>,
    previous: ChannelSessionMapping | undefined,
    projectId: string,
    executionMode: ChannelExecutionMode,
    existing?: Session,
  ): Promise<ChannelSessionMapping> {
    const { channel, chatId, bindingId } = input;
    const binding = requireBinding(channel, chatId, bindingId);
    const assistant = projectId === channelAssistantProjectId;
    if (channelModeRequiresPrivateChat(executionMode) && !canConfigurePrivateTelegramMode(chatId))
      throw new AppError('CHANNEL_PRIVATE_REQUIRED', '此模式仅可用于已配对的 Telegram 私聊。', 403);
    if (assistant) await ensureAssistantWorkspace();
    const project = store.get('projects', projectId);
    let saved: ChannelSessionMapping | undefined;
    const persist = ({ id }: Session) => {
      requireBinding(channel, chatId, bindingId);
      const latest = current(channel, chatId);
      if (latest?.routeRevision !== previous?.routeRevision)
        throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重试。', 409);
      const session = requireSession(id);
      if (session.projectId !== project.id)
        throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重试。', 409);
      if (executionMode === 'native') assertNativeExecution(nativeExecution, session, 'edit');
      if (
        executionMode !== 'readonly' &&
        session.agentRevisionId &&
        agents.requireReady(project.id, session.agentRevisionId).config.mode === 'readonly'
      )
        throw new AppError('AGENT_MODE_DENIED', '此智能体只允许只读运行。', 403);
      if (previous && channel === 'telegram')
        store.repos.telegram.batches.cancelRoute(chatId, previous.routeRevision);
      saved = store.channels.upsertSession({
        channel,
        chatId,
        atelierSessionId: session.id,
        projectId: project.id,
        workspacePath: project.path,
        updatedAt: now(),
        routeRevision: randomUUID(),
        assistantSessionId: assistant
          ? session.id
          : (latest?.assistantSessionId && activeSession(latest.assistantSessionId)?.id) || null,
        executionMode,
      });
      return saved;
    };
    if (existing) {
      await resolveProjectPath(project.path, '', { directory: true });
      store.transaction(() => persist(existing));
    } else {
      await lifecycle.create(
        { projectId, title: `Telegram · ${binding.label || chatId}` },
        persist,
      );
    }
    if (!saved) throw new Error('Channel session route was not saved.');
    const route: ChannelSessionMapping = saved;
    stopPriorRun(previous);
    store.event('channel-' + bindingId, '', 'channel.session.changed', { channel });
    return route;
  }

  function visibleRoute(route: ChannelSessionMapping | undefined) {
    if (!route || store.sideChats.isHidden(route.atelierSessionId)) return undefined;
    return route.assistantSessionId && !activeSession(route.assistantSessionId)
      ? { ...route, assistantSessionId: null }
      : route;
  }

  return {
    get: (channel: ChannelId, chatId: string) => visibleRoute(current(channel, chatId)),
    isCurrentTarget({ channel, chatId, routeRevision, atelierSessionId }: ChannelSessionMapping) {
      const route = current(channel, chatId);
      const session = route && activeSession(route.atelierSessionId);
      return (
        route?.routeRevision === routeRevision &&
        route.atelierSessionId === atelierSessionId &&
        session !== undefined &&
        session.projectId === route.projectId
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
        const assistant = !route || route.projectId === channelAssistantProjectId;
        const hidden = new Set(store.sideChats.listHiddenSessionIds());
        const unavailable = route && isDetachedChannelTarget(route.atelierSessionId);
        const sessions = new Map(
          store
            .list('sessions')
            .filter(
              (session) =>
                route &&
                !unavailable &&
                !hidden.has(session.id) &&
                (assistant
                  ? session.id === route.atelierSessionId
                  : session.projectId === route.projectId),
            )
            .map((session) => [session.id, session.title]),
        );
        const runs = store.repos.runs.listActive().flatMap(({ id, sessionId, status }) => {
          const sessionTitle = sessions.get(sessionId);
          return sessionTitle !== undefined &&
            (status === 'running' ||
              status === 'queued' ||
              status === 'awaiting_permission' ||
              status === 'stopping')
            ? [{ id, sessionTitle, status }]
            : [];
        });
        const runIds = new Set(runs.map(({ id }) => id));
        const queuedMessages = [...sessions.keys()].flatMap((id) =>
          store.repos.messageQueue.listBySession(id),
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
          projectName: route && !assistant ? store.get('projects', route.projectId).name : null,
          executionMode: route && !assistant ? route.executionMode : null,
          sessionId: unavailable ? null : (route?.atelierSessionId ?? null),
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
        const session = activeSession(previous.atelierSessionId);
        const route = visibleRoute(previous);
        if (session?.projectId === previous.projectId && route && !fresh) return route;
        if (previous.projectId !== channelAssistantProjectId) {
          const prior = requireSession(previous.atelierSessionId);
          if (prior.projectId !== previous.projectId)
            throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重新选择。', 409);
          if (prior.agentRevisionId || store.gitWorktrees.forSession(prior.id))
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
          previous?.projectId ?? channelAssistantProjectId,
          previous?.executionMode ?? 'readonly',
        );
      } catch (error) {
        requireBinding(channel, chatId, bindingId);
        const latest = visibleRoute(current(channel, chatId));
        if (
          !fresh &&
          (!previous || previous.projectId === channelAssistantProjectId) &&
          latest?.projectId === channelAssistantProjectId &&
          activeSession(latest.atelierSessionId)?.projectId === latest.projectId &&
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
        const existing = previous?.assistantSessionId
          ? activeSession(previous.assistantSessionId)
          : undefined;
        if (existing && visible?.projectId === channelAssistantProjectId) return visible;
        return change(input, previous, channelAssistantProjectId, 'readonly', existing);
      }
      const existing = target.kind === 'session' ? requireSession(target.sessionId) : undefined;
      const projectId = target.kind === 'project' ? target.projectId : existing?.projectId;
      if (!projectId || projectId === channelAssistantProjectId)
        throw new AppError('CHANNEL_PROJECT_REQUIRED', '请选择用户项目或其现有会话。', 400);
      const retained = existing && visible?.atelierSessionId === existing.id ? visible : undefined;
      const executionMode = input.executionMode ?? retained?.executionMode ?? 'edit';
      if (retained?.executionMode === executionMode) return retained;
      return change(input, previous, projectId, executionMode, existing);
    },
    stop(input: Pick<ChannelSessionResolve, 'channel' | 'chatId' | 'bindingId'>) {
      requireBinding(input.channel, input.chatId, input.bindingId);
      const route = current(input.channel, input.chatId);
      if (!route || !activeSession(route.atelierSessionId)) return false;
      const run = store.repos.runs.findActiveBySession(route.atelierSessionId);
      if (!run || run.channelRouteRevision !== route.routeRevision) return false;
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
      const session = requireSession(route.atelierSessionId);
      if (session.projectId !== route.projectId)
        throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重新发送。', 409);
      const mode = route.projectId === channelAssistantProjectId ? 'readonly' : route.executionMode;
      if (
        channelModeRequiresPrivateChat(mode) &&
        (!privateChat || !canConfigurePrivateTelegramMode(chatId))
      )
        throw new AppError(
          'CHANNEL_PRIVATE_REQUIRED',
          '此模式仅可用于已配对的 Telegram 私聊。',
          403,
        );
      return createRun(
        session.id,
        {
          text,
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
