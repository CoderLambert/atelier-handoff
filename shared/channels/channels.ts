/**
 * @file 定义外部消息通道（Telegram 等）的三端共享类型、校验契约与 IPC 通道名。
 * @implementation 使用 Zod 约束通道连接、配对、绑定、会话路由与执行模式，提供私聊要求、Token 掩码和消息分片函数。
 * @updated 2026-12-26T04:17:00-08:00
 */
import { z } from 'zod';
import type { Draft } from '../types.js';

export const channelIdSchema = z.enum(['telegram']);
export type ChannelId = z.infer<typeof channelIdSchema>;

export const channelConnectionStateSchema = z.enum([
  'disconnected',
  'connecting',
  'connected',
  'error',
]);
export type ChannelConnectionState = z.infer<typeof channelConnectionStateSchema>;

export const channelStatusSchema = z.strictObject({
  channel: channelIdSchema,
  state: channelConnectionStateSchema,
  botUsername: z.string().nullable(),
  error: z.string().nullable(),
  updatedAt: z.string(),
});
export type ChannelStatus = z.infer<typeof channelStatusSchema>;

export const channelConfigSchema = z.strictObject({
  channel: channelIdSchema,
  enabled: z.boolean(),
  hasToken: z.boolean(),
  credentialStoreAvailable: z.boolean(),
  maskedToken: z.string(),
  botUsername: z.string().nullable(),
  pushScheduleResults: z.boolean(),
});
export type ChannelConfig = z.infer<typeof channelConfigSchema>;

export const channelConfigUpdateSchema = z.strictObject({
  channel: channelIdSchema,
  token: z.string().max(512).optional(),
  clearToken: z.boolean().optional(),
  enabled: z.boolean().optional(),
  pushScheduleResults: z.boolean().optional(),
  mobileApproval: z
    .strictObject({
      chatId: z.string().min(1),
      bindingId: z.string().min(1),
      enabled: z.boolean(),
    })
    .optional(),
});
export type ChannelConfigUpdate = z.infer<typeof channelConfigUpdateSchema>;

export const channelTestRequestSchema = z.strictObject({
  channel: channelIdSchema,
  token: z.string().max(512).optional(),
});
export type ChannelTestRequest = z.infer<typeof channelTestRequestSchema>;

export const channelTestResultSchema = z.strictObject({
  ok: z.boolean(),
  botUsername: z.string().nullable(),
  error: z.string().nullable(),
});
export type ChannelTestResult = z.infer<typeof channelTestResultSchema>;

export const pendingPairingSchema = z.strictObject({
  channel: channelIdSchema,
  chatId: z.string().min(1),
  code: z.string().min(4).max(12),
  senderName: z.string(),
  senderUsername: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
});
export type PendingPairing = z.infer<typeof pendingPairingSchema>;

export const channelBindingSchema = z.strictObject({
  id: z.string().min(1),
  channel: channelIdSchema,
  chatId: z.string().min(1),
  label: z.string(),
  username: z.string().nullable(),
  createdAt: z.string(),
  mobileApproval: z.boolean().optional(),
  mirrorDesktopReplies: z.boolean().optional(),
});
export type ChannelBinding = z.infer<typeof channelBindingSchema>;

export const upsertBindingBodySchema = z.strictObject({
  id: z.string().min(1),
  channel: channelIdSchema,
  chatId: z.string().min(1),
  label: z.string(),
  username: z.string().nullable(),
});
export type UpsertBindingBody = z.infer<typeof upsertBindingBodySchema>;

// Legacy project key used only for storage compatibility and historical records.
export const channelAssistantProjectId = 'channel-assistant';

export const channelExecutionModeSchema = z.enum(['readonly', 'edit', 'automatic', 'native']);
export type ChannelExecutionMode = z.infer<typeof channelExecutionModeSchema>;

export function channelModeRequiresPrivateChat(mode: ChannelExecutionMode) {
  return mode === 'automatic' || mode === 'native';
}

export function canConfigurePrivateTelegramMode(chatId: string) {
  return /^[1-9]\d*$/u.test(chatId);
}

export function draftToChannelExecutionMode(
  draft: Pick<Draft, 'mode' | 'executionPreference' | 'approvalMode'>,
): ChannelExecutionMode {
  if (draft.mode === 'readonly') return 'readonly';
  if (draft.approvalMode === 'automatic') return 'automatic';
  if (draft.executionPreference === 'native-v1') return 'native';
  return 'edit';
}

export function applyChannelExecutionModeToDraft(draft: Draft, mode: ChannelExecutionMode): Draft {
  if (mode === 'readonly') {
    return {
      ...draft,
      mode: 'readonly',
      executionPreference: 'project-v1',
      approvalMode: undefined,
    };
  }
  if (mode === 'automatic') {
    return {
      ...draft,
      mode: 'edit',
      executionPreference: 'project-v1',
      approvalMode: 'automatic',
    };
  }
  if (mode === 'native') {
    return {
      ...draft,
      mode: 'edit',
      executionPreference: 'native-v1',
      approvalMode: undefined,
    };
  }
  return {
    ...draft,
    mode: 'edit',
    executionPreference: 'project-v1',
    approvalMode: undefined,
  };
}

const channelSessionMappingBase = z.strictObject({
  channel: channelIdSchema,
  chatId: z.string().min(1),
  atelierSessionId: z.string().min(1),
  updatedAt: z.string(),
  routeRevision: z.string(),
  assistantSessionId: z.string().min(1).nullable(),
});
export const channelSessionMappingSchema = z.discriminatedUnion('targetKind', [
  channelSessionMappingBase.extend({
    targetKind: z.literal('assistant'),
    projectId: z.null(),
    workspacePath: z.literal(''),
    executionMode: z.literal('readonly'),
  }),
  channelSessionMappingBase.extend({
    targetKind: z.literal('project'),
    projectId: z.string().min(1),
    workspacePath: z.string(),
    executionMode: channelExecutionModeSchema,
  }),
]);
export type ChannelSessionMapping = z.infer<typeof channelSessionMappingSchema>;

export const channelStateSnapshotSchema = z.strictObject({
  config: channelConfigSchema,
  status: channelStatusSchema,
  pendingPairings: z.array(pendingPairingSchema),
  bindings: z.array(channelBindingSchema),
});
export type ChannelStateSnapshot = z.infer<typeof channelStateSnapshotSchema>;

export const channelToggleRequestSchema = z.strictObject({
  channel: channelIdSchema,
  enabled: z.boolean(),
});
export type ChannelToggleRequest = z.infer<typeof channelToggleRequestSchema>;

export const channelPairingActionSchema = z.strictObject({
  channel: channelIdSchema,
  chatId: z.string().min(1),
});
export type ChannelPairingAction = z.infer<typeof channelPairingActionSchema>;

export const channelBoundChatSchema = channelPairingActionSchema.extend({
  bindingId: z.string().min(1),
});
export const channelActivitySchema = z.strictObject({
  projectName: z.string().nullable(),
  executionMode: channelExecutionModeSchema.nullable(),
  sessionId: z.string().nullable(),
  running: z.number().int().nonnegative(),
  queued: z.number().int().nonnegative(),
  approvals: z.number().int().nonnegative(),
  paused: z.number().int().nonnegative().optional(),
  deliveryUncertain: z.number().int().nonnegative().optional(),
  activeRuns: z
    .array(
      z.strictObject({
        id: z.string(),
        sessionTitle: z.string(),
        status: z.enum(['queued', 'running', 'awaiting_permission', 'stopping']),
      }),
    )
    .max(8),
});
export type ChannelActivity = z.infer<typeof channelActivitySchema>;

export const channelSessionResolveSchema = channelBoundChatSchema.extend({ fresh: z.boolean() });
export const channelSessionTargetSchema = channelBoundChatSchema.extend({
  expectedRevision: z.uuid().nullable(),
  executionMode: channelExecutionModeSchema.optional(),
  target: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('assistant') }),
    z.strictObject({ kind: z.literal('project'), projectId: z.string().min(1) }),
    z.strictObject({
      kind: z.literal('session'),
      sessionId: z.string().min(1),
      projectId: z.string().min(1).optional(),
    }),
  ]),
});
export const channelSessionMessageSchema = channelPairingActionSchema.extend({
  routeRevision: z.uuid(),
  privateChat: z.boolean().default(false),
  text: z.string(),
  idempotencyKey: z.uuid(),
});
export type ChannelSessionResolve = z.infer<typeof channelSessionResolveSchema>;
export type ChannelSessionTarget = z.infer<typeof channelSessionTargetSchema>;
export type ChannelSessionMessage = z.infer<typeof channelSessionMessageSchema>;

export const channelQueueRouteSchema = channelBoundChatSchema.extend({
  routeRevision: z.uuid(),
  sourceId: z.uuid().optional(),
});
export type ChannelQueueRoute = z.infer<typeof channelQueueRouteSchema>;

export type ChannelBoundChat = z.infer<typeof channelBoundChatSchema>;

export const channelPreferencesSchema = channelBoundChatSchema.extend({
  mirrorDesktopReplies: z.boolean().optional(),
});
export type ChannelPreferences = z.infer<typeof channelPreferencesSchema>;

export const channelApprovalTokenSchema = z
  .string()
  .regex(/^[a-f\d]{32}\.[A-Za-z0-9_-]{22}$/u)
  .length(55);
export const channelApprovalPreviewRequestSchema = channelBoundChatSchema.extend({
  routeRevision: z.uuid(),
  runId: z.string().min(1),
  permissionId: z.uuid(),
});
export const channelApprovalDecisionSchema = channelBoundChatSchema.extend({
  token: channelApprovalTokenSchema,
  decision: z.enum(['allow', 'deny']),
});
export const channelApprovalPreviewSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('desktop') }),
    z.strictObject({
      kind: z.literal('mobile'),
      token: channelApprovalTokenSchema,
      command: z.string().min(1).max(600),
      project: z.string().min(1).max(100),
    }),
  ])
  .nullable();
export type ChannelApprovalPreview = z.infer<typeof channelApprovalPreviewSchema>;
export type ChannelApprovalPreviewRequest = z.infer<typeof channelApprovalPreviewRequestSchema>;
export type ChannelApprovalDecision = z.infer<typeof channelApprovalDecisionSchema>;

export const desktopChannelsIpc = {
  getState: 'channels:get-state',
  saveConfig: 'channels:save-config',
  testConnection: 'channels:test-connection',
  toggle: 'channels:toggle',
  approvePairing: 'channels:approve-pairing',
  rejectPairing: 'channels:reject-pairing',
  unbind: 'channels:unbind',
  setSession: 'channels:set-session',
  statusChanged: 'channels:status-changed',
  pairingRequested: 'channels:pairing-requested',
} as const;

export interface DesktopChannelsBridge {
  getState(channel: ChannelId): Promise<ChannelStateSnapshot>;
  saveConfig(input: ChannelConfigUpdate): Promise<ChannelStateSnapshot>;
  testConnection(input: ChannelTestRequest): Promise<ChannelTestResult>;
  toggle(input: ChannelToggleRequest): Promise<ChannelStateSnapshot>;
  approvePairing(input: ChannelPairingAction): Promise<ChannelStateSnapshot>;
  rejectPairing(input: ChannelPairingAction): Promise<ChannelStateSnapshot>;
  unbind(input: ChannelPairingAction): Promise<ChannelStateSnapshot>;
  setSession(input: ChannelSessionTarget): Promise<ChannelSessionMapping>;
  onStatusChanged(callback: (status: ChannelStatus) => void): () => void;
  onPairingRequested(callback: (pairing: PendingPairing) => void): () => void;
}

export function maskBotToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return '';
  const colon = trimmed.indexOf(':');
  if (colon > 0 && trimmed.length - colon > 8) {
    const prefix = trimmed.slice(0, colon + 3);
    const suffix = trimmed.slice(-4);
    return `${prefix}••••••${suffix}`;
  }
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••${trimmed.slice(-4)}`;
}

export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;
export const TELEGRAM_STREAM_CHUNK_LENGTH = 3800;

export function splitTelegramMessage(
  text: string,
  maxLength = TELEGRAM_MAX_MESSAGE_LENGTH,
): string[] {
  if (!text) return [''];
  if (text.length <= maxLength) return [text];
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > maxLength) {
    const window = remaining.slice(0, maxLength);
    let splitAt = window.lastIndexOf('\n');
    if (splitAt < Math.floor(maxLength * 0.5)) {
      const spaceAt = window.lastIndexOf(' ');
      if (spaceAt >= Math.floor(maxLength * 0.5)) splitAt = spaceAt;
      else splitAt = maxLength;
    } else {
      splitAt += 1;
    }
    const piece = remaining.slice(0, splitAt);
    if (piece.length > 0) chunks.push(piece);
    remaining = remaining.slice(splitAt);
  }
  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}
