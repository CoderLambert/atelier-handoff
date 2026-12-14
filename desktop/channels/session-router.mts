/**
 * @file 解析外部通道聊天的会话路由并处理基础指令。
 * @implementation 委托运行时解析或切换会话，按当前范围处理 /new、/stop、/status，并携带路由映射转发普通消息。
 * @updated 2026-12-02T23:02:00-06:00
 */
import { basename } from 'node:path';
import {
  type ChannelActivity,
  type ChannelId,
  type ChannelSessionMapping,
  type ChannelSessionResolve,
  type ChannelSessionTarget,
} from '#shared/channels/channels.js';
import type { ChannelSessionTranslation } from './runtime-error.mjs';
import {
  buildHomeMenu,
  handleMenuAction,
  type MenuCommandStore,
} from './telegram/menu-commands.mjs';
import {
  handleScheduleTaskAction,
  type ScheduleCommandStore,
} from './telegram/schedule-commands.mjs';
import type {
  InboundMessage,
  MenuButton,
  ProjectButton,
  ProjectChoice,
  TaskButton,
} from './types.mjs';

export interface SessionRouterStore extends ScheduleCommandStore, MenuCommandStore {
  listChannelProjects?(): Promise<{ id: string; name: string }[]>;
  getChannelActivity?(
    channel: ChannelId,
    chatId: string,
    bindingId: string,
  ): Promise<ChannelActivity>;
  getChannelSession(channel: ChannelId, chatId: string): Promise<ChannelSessionMapping | null>;
  resolveChannelSession(input: ChannelSessionResolve): Promise<ChannelSessionMapping>;
  setChannelSession(input: ChannelSessionTarget): Promise<ChannelSessionMapping>;
}

export interface SessionRunHooks {
  stopActiveRun?(channel: ChannelId, chatId: string): Promise<boolean>;
  isRunActive?(channel: ChannelId, chatId: string): boolean;
  triggerRebuild?(channel: ChannelId, chatId: string): Promise<string>;
}

const localCommands = [
  '/menu',
  '/projects',
  '/sessions',
  '/tasks',
  '/status',
  '/new',
  '/stop',
  '/rebuild',
  '/git',
] as const;
type LocalCommand = (typeof localCommands)[number];
const projectPageSize = 8;

export type SessionRouteResult =
  | {
      kind: 'command';
      command: LocalCommand;
      replyText: string;
      buttons?: ProjectButton[];
      taskButtons?: TaskButton[][];
      menuButtons?: MenuButton[][];
      document?: { filename: string; content: string; caption?: string };
    }
  | { kind: 'forward'; mapping: ChannelSessionMapping; text: string };

export function parseSlashCommand(text: string): LocalCommand | null {
  const firstToken = text.trim().split(/\s+/)[0] ?? '';
  const normalized = firstToken.replace(/@[\w_]+$/u, '').toLowerCase();
  return localCommands.find((command) => command === normalized) ?? null;
}

export class SessionRouter {
  private hooks: SessionRunHooks = {};

  constructor(
    private readonly store: SessionRouterStore,
    private readonly translate: ChannelSessionTranslation,
  ) {}

  setRunHooks(hooks: SessionRunHooks): void {
    this.hooks = hooks;
  }

  set(input: ChannelSessionTarget): Promise<ChannelSessionMapping> {
    return this.store.setChannelSession(input);
  }

  async stop(channel: ChannelId, chatId: string): Promise<boolean> {
    return (await this.hooks.stopActiveRun?.(channel, chatId)) ?? false;
  }

  private scopeLabel(mapping?: ChannelSessionMapping | null) {
    return !mapping || mapping.targetKind === 'assistant'
      ? this.translate('host.channels.sessionAssistant')
      : this.translate('host.channels.sessionProject', { name: basename(mapping.workspacePath) });
  }

  private modeLabel(mode: ChannelSessionMapping['executionMode']) {
    const labels = {
      readonly: 'host.channels.sessionModeReadonly',
      edit: 'host.channels.sessionModeEdit',
      automatic: 'host.channels.sessionModeAutomatic',
      native: 'host.channels.sessionModeNative',
    } as const;
    return this.translate('host.channels.sessionMode', {
      mode: this.translate(labels[mode]),
    });
  }

  private async projects(message: InboundMessage, bindingId: string, choice: ProjectChoice) {
    const t = this.translate;
    const { channel, chatId } = message;
    if (!message.privateChat) return { replyText: t('host.channels.sessionProjectsPrivate') };
    if (!this.store.listChannelProjects)
      return { replyText: t('host.channels.sessionUnavailable') };
    const [projects, current] = await Promise.all([
      this.store.listChannelProjects(),
      this.store.getChannelSession(channel, chatId),
    ]);
    const currentProject = current?.projectId ?? null;
    if (choice.kind !== 'page') {
      const project =
        choice.kind === 'project'
          ? projects.find(({ id }) => id === choice.projectId)
          : { id: null, name: t('host.channels.sessionAssistantButton') };
      if (!project) return { replyText: t('host.channels.sessionProjectUnavailable') };
      if (current && project.id === currentProject)
        return {
          replyText: t('host.channels.sessionProjectAlreadySelected', { name: project.name }),
        };
      await this.set({
        channel,
        chatId,
        bindingId,
        expectedRevision: current?.routeRevision ?? null,
        target: choice,
      });
      return { replyText: t('host.channels.sessionProjectSwitched', { name: project.name }) };
    }
    const offset = choice.offset < projects.length ? choice.offset : 0;
    const mark = (id: string | null, name: string) =>
      (id === currentProject ? `✅ ${name}` : name).slice(0, 80);
    const buttons: ProjectButton[] = [
      {
        label: mark(null, t('host.channels.sessionAssistantButton')),
        action: { kind: 'assistant' },
      },
      ...projects.slice(offset, offset + projectPageSize).map(({ id, name }): ProjectButton => ({
        label: mark(id, name || id),
        action: { kind: 'project', projectId: id },
      })),
    ];
    if (offset > 0)
      buttons.push({
        label: t('host.channels.sessionProjectsPrevious'),
        action: { kind: 'page', offset: offset - projectPageSize },
      });
    if (offset + projectPageSize < projects.length)
      buttons.push({
        label: t('host.channels.sessionProjectsNext'),
        action: { kind: 'page', offset: offset + projectPageSize },
      });
    return {
      replyText: t(
        projects.length
          ? 'host.channels.sessionProjectsChoose'
          : 'host.channels.sessionProjectsEmpty',
      ),
      buttons,
    };
  }

  async routeMessage(message: InboundMessage, bindingId: string): Promise<SessionRouteResult> {
    const { channel, chatId } = message;
    const command = parseSlashCommand(message.text);
    const t = this.translate;

    if (command === '/menu' || message.menuAction) {
      if (!message.privateChat || message.chatId !== message.senderId) {
        return {
          kind: 'command',
          command: '/menu',
          replyText: t('host.channels.sessionRebuildPrivateOnly'),
        };
      }
      if (!message.menuAction) {
        const home = buildHomeMenu();
        return {
          kind: 'command',
          command: '/menu',
          replyText: home.replyText,
          menuButtons: home.menuButtons,
        };
      }
      const triggerRebuild = this.hooks.triggerRebuild;
      const res = await handleMenuAction(this.store, {
        channel,
        chatId,
        bindingId,
        action: message.menuAction,
        onNewSession: async () => {
          const fresh = await this.store.resolveChannelSession({
            channel,
            chatId,
            bindingId,
            fresh: true,
          });
          return t('host.channels.sessionNew', { id: fresh.atelierSessionId.slice(0, 8) });
        },
        onTriggerRebuild: triggerRebuild ? () => triggerRebuild(channel, chatId) : undefined,
      });
      return {
        kind: 'command',
        command: '/menu',
        replyText: res.replyText,
        menuButtons: res.menuButtons,
        document: res.document,
      };
    }

    if (command === '/sessions' || command === '/git') {
      if (!message.privateChat || message.chatId !== message.senderId) {
        return {
          kind: 'command',
          command,
          replyText: t('host.channels.sessionRebuildPrivateOnly'),
        };
      }
      const res = await handleMenuAction(this.store, {
        channel,
        chatId,
        bindingId,
        action: command === '/sessions' ? 'am:sess:0' : 'am:git:st',
      });
      return {
        kind: 'command',
        command,
        replyText: res.replyText,
        menuButtons: res.menuButtons,
        document: res.document,
      };
    }

    if (command === '/tasks' || message.taskAction) {
      if (!message.privateChat) {
        return {
          kind: 'command',
          command: '/tasks',
          replyText: t('host.channels.sessionProjectsPrivate'),
        };
      }
      const reply = await handleScheduleTaskAction(
        this.store,
        message.taskAction ?? { kind: 'list', offset: 0 },
        async (targetProjectId) => {
          if (!this.store.listChannelProjects) return null;
          const [projects, current] = await Promise.all([
            this.store.listChannelProjects(),
            this.store.getChannelSession(channel, chatId),
          ]);
          const proj = projects.find((item) => item.id === targetProjectId);
          if (!proj) return null;
          if (current?.projectId !== targetProjectId) {
            await this.set({
              channel,
              chatId,
              bindingId,
              expectedRevision: current?.routeRevision ?? null,
              target: { kind: 'project', projectId: targetProjectId },
            });
          }
          return proj.name;
        },
      );
      return {
        kind: 'command',
        command: '/tasks',
        ...reply,
      };
    }

    if (command === '/projects' || message.projectAction) {
      return {
        kind: 'command',
        command: '/projects',
        ...(await this.projects(
          message,
          bindingId,
          message.projectAction ?? { kind: 'page', offset: 0 },
        )),
      };
    }

    if (command === '/new') {
      const fresh = await this.store.resolveChannelSession({
        channel,
        chatId,
        bindingId,
        fresh: true,
      });
      return {
        kind: 'command',
        command: '/new',
        replyText: [
          t('host.channels.sessionNew', { id: fresh.atelierSessionId.slice(0, 8) }),
          ...(message.privateChat === false ? [] : [this.scopeLabel(fresh)]),
          ...(fresh.targetKind === 'assistant' ? [] : [this.modeLabel(fresh.executionMode)]),
        ].join('\n'),
      };
    }

    if (command === '/stop') {
      const stopped = await this.stop(channel, chatId);
      return {
        kind: 'command',
        command: '/stop',
        replyText: t(stopped ? 'host.channels.sessionStopping' : 'host.channels.sessionIdle'),
      };
    }

    if (command === '/rebuild') {
      if (!message.privateChat || message.chatId !== message.senderId) {
        return {
          kind: 'command',
          command: '/rebuild',
          replyText: t('host.channels.sessionRebuildPrivateOnly'),
        };
      }
      const replyText = this.hooks.triggerRebuild
        ? await this.hooks.triggerRebuild(channel, chatId)
        : t('host.channels.sessionRebuildUnavailable');
      return {
        kind: 'command',
        command: '/rebuild',
        replyText,
      };
    }

    if (command === '/status') {
      if (message.privateChat && this.store.getChannelActivity) {
        const activity = await this.store.getChannelActivity(channel, chatId, bindingId);
        const labels = {
          running: 'host.channels.sessionStatusRunning',
          queued: 'host.channels.sessionStatusQueued',
          awaiting_permission: 'host.channels.sessionStatusApproval',
          stopping: 'host.channels.sessionStatusStopping',
        } as const;
        return {
          kind: 'command',
          command,
          replyText: [
            activity.projectName === null
              ? this.scopeLabel()
              : t('host.channels.sessionProject', { name: activity.projectName }),
            ...(activity.executionMode ? [this.modeLabel(activity.executionMode)] : []),
            activity.sessionId
              ? t('host.channels.sessionCurrent', { id: activity.sessionId.slice(0, 8) })
              : t('host.channels.sessionMissing'),
            t('host.channels.sessionActivity', {
              running: String(activity.running),
              queued: String(activity.queued),
              approvals: String(activity.approvals),
            }),
            ...(activity.paused
              ? [t('host.channels.sessionPausedQueue', { count: String(activity.paused) })]
              : []),
            ...(activity.deliveryUncertain
              ? [
                  t('host.channels.sessionUnknownDelivery', {
                    count: String(activity.deliveryUncertain),
                  }),
                ]
              : []),
            ...activity.activeRuns.map(
              ({ status, sessionTitle, id }) =>
                `• ${t(labels[status])} · ${sessionTitle.replace(/\s+/gu, ' ').slice(0, 100)} (${id.slice(0, 8)})`,
            ),
          ].join('\n'),
        };
      }
      const existing =
        message.privateChat === false ? null : await this.store.getChannelSession(channel, chatId);
      const running = this.hooks.isRunActive?.(channel, chatId) ?? false;
      return {
        kind: 'command',
        command: '/status',
        replyText: [
          t(running ? 'host.channels.sessionRunning' : 'host.channels.sessionIdle'),
          ...(message.privateChat === false ? [] : [this.scopeLabel(existing)]),
          ...(existing?.targetKind === 'project' ? [this.modeLabel(existing.executionMode)] : []),
          existing
            ? t('host.channels.sessionCurrent', { id: existing.atelierSessionId.slice(0, 8) })
            : t('host.channels.sessionMissing'),
        ].join('\n'),
      };
    }

    const mapping = await this.store.resolveChannelSession({
      channel,
      chatId,
      bindingId,
      fresh: false,
    });
    return {
      kind: 'forward',
      mapping,
      text: message.text,
    };
  }
}
