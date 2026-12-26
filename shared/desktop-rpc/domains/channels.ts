/**
 * @file 声明桌面端外部消息通道（请求-响应部分，8 条通道）的 Typed RPC 契约。
 * @implementation 复用 shared/channels/channels.ts 的既有通道与 Zod schema，事件推送仍保留在独立订阅通道。
 * @updated 2026-12-26T06:13:00-06:00
 */
import {
  channelConfigUpdateSchema,
  channelIdSchema,
  channelPairingActionSchema,
  channelSessionMappingSchema,
  channelSessionTargetSchema,
  channelStateSnapshotSchema,
  channelTestRequestSchema,
  channelTestResultSchema,
  channelToggleRequestSchema,
  desktopChannelsIpc,
} from '#shared/channels/channels.js';
import { defineRpcProcedure } from '../types.js';

export const channelsRpcContract = {
  'channels.getState': defineRpcProcedure({
    channel: desktopChannelsIpc.getState,
    input: channelIdSchema,
    output: channelStateSnapshotSchema,
  }),
  'channels.saveConfig': defineRpcProcedure({
    channel: desktopChannelsIpc.saveConfig,
    input: channelConfigUpdateSchema,
    output: channelStateSnapshotSchema,
  }),
  'channels.testConnection': defineRpcProcedure({
    channel: desktopChannelsIpc.testConnection,
    input: channelTestRequestSchema,
    output: channelTestResultSchema,
  }),
  'channels.toggle': defineRpcProcedure({
    channel: desktopChannelsIpc.toggle,
    input: channelToggleRequestSchema,
    output: channelStateSnapshotSchema,
  }),
  'channels.approvePairing': defineRpcProcedure({
    channel: desktopChannelsIpc.approvePairing,
    input: channelPairingActionSchema,
    output: channelStateSnapshotSchema,
  }),
  'channels.rejectPairing': defineRpcProcedure({
    channel: desktopChannelsIpc.rejectPairing,
    input: channelPairingActionSchema,
    output: channelStateSnapshotSchema,
  }),
  'channels.unbind': defineRpcProcedure({
    channel: desktopChannelsIpc.unbind,
    input: channelPairingActionSchema,
    output: channelStateSnapshotSchema,
  }),
  'channels.setSession': defineRpcProcedure({
    channel: desktopChannelsIpc.setSession,
    input: channelSessionTargetSchema,
    output: channelSessionMappingSchema,
  }),
} as const;

export type ChannelsRpcContract = typeof channelsRpcContract;
