/**
 * @file 管理已配对聊天的独立会话与显式项目会话关联。
 * @implementation 在运行时解析会话归属，原子创建会话和路由，并在远程运行提交前复核路由版本。
 * @updated 2026-11-29T12:00:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import {
  channelAssistantProjectId,
  type ChannelActivity,
  type ChannelId,
  type ChannelSessionMapping,
  type ChannelSessionMessage,
  type ChannelSessionResolve,
  type ChannelSessionTarget,
} from '../../../shared/channels.js';
import { AppError, now, type Session } from '../../../shared/types.js';
import { resolveProjectPath } from '../../files.js';
import type { Store } from '../../store.js';
import type { StartRun } from '../runs/create-run.js';
import type { SessionLifecycle } from '../sessions/lifecycle.js';

export function createChannelSessionRouting(
  store: Store,
  lifecycle: Pick<SessionLifecycle, 'create'>,
  createRun: StartRun,
) {
  function current(channel: ChannelId, chatId: string) {
    const route = store.channels.getSession(channel, chatId);
    return route?.routeRevision ? route : undefined;
  }

  function requireBinding(channel: ChannelId, chatId: string, bindingId?: string) {
    const binding = store.channels.findBinding(channel, chatId);
    if (!binding || (bindingId !== undefined && binding.id !== bindingId))
      throw new AppError('CHANNEL_BINDING_CHANGED', '配对已变化，请重新配对后再试。', 409);
    return binding;
  }

  function activeSession(id: string): Session | undefined {
    try {
      const session = store.get('sessions', id);
      return session.status === 'active' && !session.creatingFork ? session : undefined;
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
      return undefined;
    }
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
    existing?: Session,
  ): Promise<ChannelSessionMapping> {
    const { channel, chatId, bindingId } = input;
    const binding = requireBinding(channel, chatId, bindingId);
    const assistant = projectId === channelAssistantProjectId;
    if (assistant) await ensureAssistantWorkspace();
    const project = store.get('projects', projectId);
    let saved: ChannelSessionMapping | undefined;
    const persist = (session: Session) => {
      requireBinding(channel, chatId, bindingId);
      if (current(channel, chatId)?.routeRevision !== previous?.routeRevision)
        throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重试。', 409);
      saved = store.channels.upsertSession({
        channel,
        chatId,
        atelierSessionId: session.id,
        projectId: project.id,
        workspacePath: project.path,
        updatedAt: now(),
        routeRevision: randomUUID(),
        assistantSessionId: assistant ? session.id : (previous?.assistantSessionId ?? null),
      });
      return saved;
    };
    if (existing) {
      await resolveProjectPath(project.path, '', { directory: true });
      store.transaction(() => persist(requireSession(existing.id)));
    } else {
      await lifecycle.create(
        { projectId, title: `Telegram · ${binding.label || chatId}` },
        persist,
      );
    }
    if (!saved) throw new Error('Channel session route was not saved.');
    const route: ChannelSessionMapping = saved;
    store.event('channel-' + bindingId, '', 'channel.session.changed', { channel });
    return route;
  }

  return {
    get: current,
    activity({
      channel,
      chatId,
      bindingId,
    }: Pick<ChannelSessionResolve, 'channel' | 'chatId' | 'bindingId'>): ChannelActivity {
      return store.readTransaction(() => {
        requireBinding(channel, chatId, bindingId);
        const route = current(channel, chatId);
        const assistant = !route || route.projectId === channelAssistantProjectId;
        const sessions = new Map(
          store
            .list('sessions')
            .filter(
              (session) =>
                route &&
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
        return {
          projectName: route && !assistant ? store.get('projects', route.projectId).name : null,
          sessionId: route?.atelierSessionId ?? null,
          running: runs.filter(({ status }) => status !== 'queued').length,
          queued:
            runs.filter(({ status }) => status === 'queued').length +
            [...sessions.keys()].reduce(
              (count, id) => count + store.repos.messageQueue.listBySession(id).length,
              0,
            ),
          approvals: store.repos.permissions.listPending().filter(({ runId }) => runIds.has(runId))
            .length,
          activeRuns: runs.slice(-8).reverse(),
        };
      });
    },
    list(channel: ChannelId) {
      return store.channels.listSessions(channel).filter(({ routeRevision }) => routeRevision);
    },
    async resolve(input: ChannelSessionResolve): Promise<ChannelSessionMapping> {
      const { channel, chatId, bindingId, fresh } = input;
      requireBinding(channel, chatId, bindingId);
      const previous = current(channel, chatId);
      if (previous) {
        const session = activeSession(previous.atelierSessionId);
        if (session && !fresh) return previous;
        if (previous.projectId !== channelAssistantProjectId) {
          const prior = requireSession(previous.atelierSessionId);
          if (prior.agentRevisionId || store.gitWorktrees.forSession(prior.id))
            throw new AppError(
              'CHANNEL_NEW_SCOPE',
              '此会话绑定了智能体或独立工作树，请在桌面端选择新的会话。',
              409,
            );
        }
      }
      try {
        return await change(input, previous, previous?.projectId ?? channelAssistantProjectId);
      } catch (error) {
        requireBinding(channel, chatId, bindingId);
        const latest = current(channel, chatId);
        if (
          !fresh &&
          !previous &&
          latest?.projectId === channelAssistantProjectId &&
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
      if ((previous?.routeRevision ?? null) !== input.expectedRevision)
        throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重新打开设置。', 409);
      if (target.kind === 'assistant') {
        const existing = previous?.assistantSessionId
          ? activeSession(previous.assistantSessionId)
          : undefined;
        if (existing && previous?.projectId === channelAssistantProjectId) return previous;
        return change(input, previous, channelAssistantProjectId, existing);
      }
      const existing = target.kind === 'session' ? requireSession(target.sessionId) : undefined;
      const projectId = target.kind === 'project' ? target.projectId : existing?.projectId;
      if (!projectId || projectId === channelAssistantProjectId)
        throw new AppError('CHANNEL_PROJECT_REQUIRED', '请选择用户项目或其现有会话。', 400);
      if (existing && previous?.atelierSessionId === existing.id) return previous;
      return change(input, previous, projectId, existing);
    },
    send(input: ChannelSessionMessage) {
      const { channel, chatId, routeRevision, text, idempotencyKey } = input;
      const requireRoute = () => {
        const route = current(channel, chatId);
        if (!route || route.routeRevision !== routeRevision)
          throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重新发送。', 409);
        requireBinding(channel, chatId);
        return route;
      };
      const route = requireRoute();
      const session = requireSession(route.atelierSessionId);
      return createRun(
        session.id,
        {
          text,
          idempotencyKey,
          mode:
            route.projectId === channelAssistantProjectId
              ? 'readonly'
              : session.agentRevisionId
                ? session.draft.mode
                : 'edit',
          executionPreference: 'project-v1',
        },
        null,
        undefined,
        { validateChannelRoute: requireRoute },
      );
    },
  };
}
