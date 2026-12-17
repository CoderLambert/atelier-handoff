/**
 * @file 定义 Tier 2 受信宿主扩展的 WebSocket 双子协议单次票据握手与多路复用流式帧契约。
 * @implementation 锁定 atelier.plugin.v1 命名子协议、256 KiB Credit 背压窗口与客户端/服务端双向帧 Zod Schema，保持 shared 层零运行时依赖。
 * @updated 2026-12-17T23:12:00+08:00
 */
import { z } from 'zod';

export const PLUGIN_WS_SUBPROTOCOL = 'atelier.plugin.v1' as const;
export const PLUGIN_WS_TICKET_PREFIX = 'ticket.' as const;
export const PLUGIN_WS_TICKET_TTL_MS = 30_000;
export const PLUGIN_STREAM_WINDOW_BYTES = 256 * 1024;
export const PLUGIN_WS_MAX_FRAME_BYTES = 1024 * 1024;
export const PLUGIN_WS_HEARTBEAT_MS = 15_000;
export const PLUGIN_WS_HEARTBEAT_TIMEOUT_MS = 45_000;

export const pluginWsTicketRequestSchema = z.strictObject({
  projectId: z.string().trim().min(1).max(256).nullable().optional(),
});

export type PluginWsTicketRequest = z.infer<typeof pluginWsTicketRequestSchema>;

export const pluginWsTicketResponseSchema = z.looseObject({
  ticket: z.string().min(1),
  expiresAt: z.number(),
  protocol: z.literal(PLUGIN_WS_SUBPROTOCOL),
  wsPath: z.string().min(1),
});

export type PluginWsTicketResponse = z.infer<typeof pluginWsTicketResponseSchema>;

const identifierSchema = z.string().trim().min(1).max(128);

export const pluginWsClientFrameSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('rpc.call'),
    id: identifierSchema,
    method: identifierSchema,
    params: z.unknown().optional(),
  }),
  z.strictObject({
    type: z.literal('stream.open'),
    streamId: identifierSchema,
    method: identifierSchema,
    params: z.unknown().optional(),
  }),
  z.strictObject({
    type: z.literal('stream.ack'),
    streamId: identifierSchema,
    bytes: z
      .number()
      .int()
      .min(1)
      .max(16 * 1024 * 1024),
  }),
  z.strictObject({
    type: z.literal('stream.cancel'),
    streamId: identifierSchema,
  }),
  z.strictObject({
    type: z.literal('ping'),
    ts: z.number().optional(),
  }),
]);

export type PluginWsClientFrame = z.infer<typeof pluginWsClientFrameSchema>;

export interface PluginWsSerializedError {
  readonly code: string;
  readonly message: string;
}

export type PluginWsServerFrame =
  | {
      readonly type: 'ready';
      readonly pluginId: string;
      readonly projectId: string | null;
      readonly windowBytes: number;
    }
  | {
      readonly type: 'rpc.result';
      readonly id: string;
      readonly ok: true;
      readonly result: unknown;
    }
  | {
      readonly type: 'rpc.result';
      readonly id: string;
      readonly ok: false;
      readonly error: PluginWsSerializedError;
    }
  | {
      readonly type: 'stream.opened';
      readonly streamId: string;
    }
  | {
      readonly type: 'stream.chunk';
      readonly streamId: string;
      readonly data: unknown;
      readonly bytes: number;
    }
  | {
      readonly type: 'stream.end';
      readonly streamId: string;
      readonly result?: unknown;
    }
  | {
      readonly type: 'stream.error';
      readonly streamId: string;
      readonly error: PluginWsSerializedError;
    }
  | {
      readonly type: 'worker.event';
      readonly event: string;
      readonly payload?: unknown;
    }
  | {
      readonly type: 'pong';
      readonly ts?: number;
    }
  | {
      readonly type: 'error';
      readonly code: string;
      readonly message: string;
    };
