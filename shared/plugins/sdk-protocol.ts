/**
 * @file 定义外部插件沙箱 iframe 与工作台宿主之间的 @atelier/plugin-sdk 通信协议与类型契约。
 * @implementation 基于 MessageChannel 专用端口进行类型化 RPC 与宿主事件推送，严禁依赖同源特权或宿主全局对象。
 * @updated 2026-12-17T17:00:00+08:00
 */
import { z } from 'zod';

export const ATELIER_PLUGIN_SDK_PROTOCOL_VERSION = 1 as const;
export const ATELIER_PLUGIN_INIT_MESSAGE_TYPE = 'atelier:plugin-init' as const;

export interface PluginBridgeContext {
  pluginId: string;
  projectId: string | null;
  sessionId: string | null;
  locale: 'zh-CN' | 'en';
  theme: 'light' | 'dark';
  cssVars: Record<string, string>;
}

export interface PluginBridgeInitMessage {
  type: typeof ATELIER_PLUGIN_INIT_MESSAGE_TYPE;
  protocolVersion: typeof ATELIER_PLUGIN_SDK_PROTOCOL_VERSION;
  context: PluginBridgeContext;
}

export const pluginBridgeRpcRequestSchema = z.discriminatedUnion('method', [
  z.strictObject({
    kind: z.literal('rpc-request'),
    id: z.string().min(1).max(128),
    method: z.literal('context.get'),
    params: z.strictObject({}).optional(),
  }),
  z.strictObject({
    kind: z.literal('rpc-request'),
    id: z.string().min(1).max(128),
    method: z.literal('storage.list'),
    params: z
      .strictObject({
        scope: z.enum(['project', 'global']).default('project'),
        prefix: z.string().max(160).optional(),
      })
      .optional(),
  }),
  z.strictObject({
    kind: z.literal('rpc-request'),
    id: z.string().min(1).max(128),
    method: z.literal('storage.get'),
    params: z.strictObject({
      scope: z.enum(['project', 'global']).default('project'),
      key: z.string().min(1).max(160),
    }),
  }),
  z.strictObject({
    kind: z.literal('rpc-request'),
    id: z.string().min(1).max(128),
    method: z.literal('storage.put'),
    params: z.strictObject({
      scope: z.enum(['project', 'global']).default('project'),
      key: z.string().min(1).max(160),
      value: z.unknown(),
    }),
  }),
  z.strictObject({
    kind: z.literal('rpc-request'),
    id: z.string().min(1).max(128),
    method: z.literal('storage.delete'),
    params: z.strictObject({
      scope: z.enum(['project', 'global']).default('project'),
      key: z.string().min(1).max(160),
    }),
  }),
  z.strictObject({
    kind: z.literal('rpc-request'),
    id: z.string().min(1).max(128),
    method: z.literal('toast.show'),
    params: z.strictObject({
      message: z.string().trim().min(1).max(300),
      variant: z.enum(['info', 'success', 'error']).default('info'),
    }),
  }),
  z.strictObject({
    kind: z.literal('rpc-request'),
    id: z.string().min(1).max(128),
    method: z.literal('worker.call'),
    params: z.strictObject({
      method: z.string().trim().min(1).max(128),
      args: z.unknown().optional(),
    }),
  }),
]);

export type PluginBridgeRpcRequest = z.infer<typeof pluginBridgeRpcRequestSchema>;

export type PluginBridgeRpcResponse =
  | {
      kind: 'rpc-response';
      id: string;
      ok: true;
      result: unknown;
    }
  | {
      kind: 'rpc-response';
      id: string;
      ok: false;
      error: { code: string; message: string };
    };

export type PluginBridgeHostEvent =
  | {
      kind: 'host-event';
      event: 'theme.changed';
      payload: { theme: 'light' | 'dark'; cssVars: Record<string, string> };
    }
  | {
      kind: 'host-event';
      event: 'context.changed';
      payload: PluginBridgeContext;
    }
  | {
      kind: 'host-event';
      event: 'storage.updated';
      payload: { pluginId: string; scope: string; key: string; action: 'put' | 'delete' };
    };
