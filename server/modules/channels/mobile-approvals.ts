/**
 * @file 为 Telegram 私聊投影和裁决版本化的单次工具审批。
 * @implementation 签名绑定配对代次、路由、运行和审批版本，提交时复用本地审批服务。
 * @updated 2026-11-29T04:48:00+08:00
 */
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  canConfigurePrivateTelegramMode,
  type ChannelApprovalDecision,
  type ChannelApprovalPreview,
  type ChannelApprovalPreviewRequest,
  type ChannelBoundChat,
} from '../../../shared/channels.js';
import { AppError, type Permission } from '../../../shared/types.js';
import type { PermissionService } from '../../permissions.js';
import type { Store } from '../../store.js';
import { currentChannelRouteSession } from './route-session.js';

const literalCommand =
  /^(?:git (?:switch -c|branch) |mkdir |touch )([A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*)$/u;

export function mobileApprovalCommand(command: string | null): string | undefined {
  if (!command || command.length > 180) return undefined;
  const match = literalCommand.exec(command);
  return match?.[0] === command ? command : undefined;
}

function staleApproval() {
  return new AppError('CHANNEL_APPROVAL_STALE', '此审批已处理、过期或授权发生变化。', 409);
}

function permissionIdFromToken(token: string) {
  return [
    token.slice(0, 8),
    token.slice(8, 12),
    token.slice(12, 16),
    token.slice(16, 20),
    token.slice(20, 32),
  ].join('-');
}

export function createMobileApprovals(
  store: Store,
  permissions: Pick<PermissionService, 'decide'>,
) {
  const secret = randomBytes(32);

  function currentBinding(input: ChannelBoundChat) {
    const binding = store.channels.findBinding(input.channel, input.chatId);
    if (binding?.id !== input.bindingId || !canConfigurePrivateTelegramMode(input.chatId))
      throw staleApproval();
    return binding;
  }

  function pending(input: ChannelBoundChat, permission: Permission) {
    currentBinding(input);
    const route = store.channels.getSession(input.channel, input.chatId);
    const run = store.get('runs', permission.runId);
    if (
      permission.status !== 'pending' ||
      Date.parse(permission.expiresAt) <= Date.now() ||
      route?.targetKind !== 'project' ||
      !route.routeRevision ||
      route.routeRevision !== run.channelRouteRevision ||
      route.atelierSessionId !== permission.sessionId ||
      route.atelierSessionId !== run.sessionId ||
      !currentChannelRouteSession(store, route) ||
      route.projectId !== run.projectId ||
      !['running', 'awaiting_permission'].includes(run.status)
    )
      throw staleApproval();
    const command =
      permission.kind === 'command' &&
      permission.path === null &&
      run.executor === 'project-v1' &&
      store.get('tools', permission.toolCallId).name === 'mcp__atelier__run_command'
        ? mobileApprovalCommand(permission.command)
        : undefined;
    return { route, command, revision: store.channels.mobileApprovalRevision(input.bindingId) };
  }

  function tokenFor(permission: Permission, bindingId: string, route: string, revision: string) {
    const signature = createHmac('sha256', secret)
      .update(
        JSON.stringify([
          permission.id,
          permission.version,
          permission.runId,
          bindingId,
          route,
          revision,
        ]),
      )
      .digest()
      .subarray(0, 16)
      .toString('base64url');
    return `${permission.id.replaceAll('-', '')}.${signature}`;
  }

  return {
    setEnabled(input: ChannelBoundChat, enabled: boolean) {
      const binding = currentBinding(input);
      const active = store.channels.mobileApprovalRevision(binding.id) !== undefined;
      if (active !== enabled)
        store.channels.setMobileApprovalRevision(binding.id, enabled ? randomUUID() : undefined);
    },

    preview(input: ChannelApprovalPreviewRequest): ChannelApprovalPreview {
      const permission = store.get('permissions', input.permissionId);
      if (permission.runId !== input.runId) throw staleApproval();
      const { route, command, revision } = pending(input, permission);
      if (route.routeRevision !== input.routeRevision) throw staleApproval();
      if (!revision) return null;
      if (!command) return { kind: 'desktop' };
      const project = store
        .get('projects', route.projectId)
        .name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ')
        .trim();
      return {
        kind: 'mobile',
        token: tokenFor(permission, input.bindingId, route.routeRevision, revision),
        command,
        project: project.slice(0, 100) || 'Atelier',
      };
    },

    async decide(input: ChannelApprovalDecision) {
      const permissionId = permissionIdFromToken(input.token);
      const authorize = () => {
        const permission = store.get('permissions', permissionId);
        const { route, command, revision } = pending(input, permission);
        if (!command || !revision) throw staleApproval();
        const expected = tokenFor(permission, input.bindingId, route.routeRevision, revision);
        if (!timingSafeEqual(Buffer.from(input.token), Buffer.from(expected)))
          throw staleApproval();
        return permission;
      };
      const permission = authorize();
      await permissions.decide(permission.id, input.decision, permission.version, { authorize });
    },
  };
}
