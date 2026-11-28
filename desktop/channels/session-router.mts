/**
 * @file 解析外部通道聊天的会话路由并处理基础指令。
 * @implementation 委托运行时解析或切换会话，按当前范围处理 /new、/stop、/status，并携带路由映射转发普通消息。
 * @updated 2026-11-29T03:00:49+08:00
 */
import { basename } from 'node:path';
import {
  channelAssistantProjectId,
  type ChannelId,
  type ChannelSessionMapping,
  type ChannelSessionResolve,
  type ChannelSessionTarget,
} from '../../shared/channels.js';
import type { ChannelSessionTranslation } from './runtime-error.mjs';
import type { InboundMessage } from './types.mjs';

export interface SessionRouterStore {
  getChannelSession(channel: ChannelId, chatId: string): Promise<ChannelSessionMapping | null>;
  resolveChannelSession(input: ChannelSessionResolve): Promise<ChannelSessionMapping>;
  setChannelSession(input: ChannelSessionTarget): Promise<ChannelSessionMapping>;
}

export interface SessionRunHooks {
  stopActiveRun?(channel: ChannelId, chatId: string): Promise<boolean>;
  isRunActive?(channel: ChannelId, chatId: string): boolean;
}

export type SessionRouteResult =
  | { kind: 'command'; command: '/new' | '/stop' | '/status'; replyText: string }
  | { kind: 'forward'; mapping: ChannelSessionMapping; text: string };

export function parseSlashCommand(text: string): '/new' | '/stop' | '/status' | null {
  const firstToken = text.trim().split(/\s+/)[0] ?? '';
  const normalized = firstToken.replace(/@[\w_]+$/u, '').toLowerCase();
  if (normalized === '/new' || normalized === '/stop' || normalized === '/status') {
    return normalized;
  }
  return null;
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
    return !mapping || mapping.projectId === channelAssistantProjectId
      ? this.translate('host.channels.sessionAssistant')
      : this.translate('host.channels.sessionProject', { name: basename(mapping.workspacePath) });
  }

  private modeLabel(mapping: ChannelSessionMapping) {
    const labels = {
      readonly: 'host.channels.sessionModeReadonly',
      edit: 'host.channels.sessionModeEdit',
      automatic: 'host.channels.sessionModeAutomatic',
      native: 'host.channels.sessionModeNative',
    } as const;
    return this.translate('host.channels.sessionMode', {
      mode: this.translate(labels[mapping.executionMode]),
    });
  }

  async routeMessage(message: InboundMessage, bindingId: string): Promise<SessionRouteResult> {
    const { channel, chatId } = message;
    const command = parseSlashCommand(message.text);
    const t = this.translate;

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
          this.scopeLabel(fresh),
          ...(fresh.projectId === channelAssistantProjectId ? [] : [this.modeLabel(fresh)]),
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

    if (command === '/status') {
      const existing = await this.store.getChannelSession(channel, chatId);
      const running = this.hooks.isRunActive?.(channel, chatId) ?? false;
      return {
        kind: 'command',
        command: '/status',
        replyText: [
          t(running ? 'host.channels.sessionRunning' : 'host.channels.sessionIdle'),
          this.scopeLabel(existing),
          ...(existing && existing.projectId !== channelAssistantProjectId
            ? [this.modeLabel(existing)]
            : []),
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
