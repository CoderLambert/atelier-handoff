/**
 * @file 定义浏览器 Vimium 安装与启用偏好的 IPC 契约。
 * @implementation 仅暴露本地导入和启用配置，不接收文件路径。
 * @updated 2026-11-29T12:00:00+08:00
 */
import { z } from 'zod';
import { desktopBrowserProjectIdSchema } from './desktop-browser.js';

export const desktopBrowserExtensionChannel = 'browser:vimium';
export const desktopBrowserExtensionModeSchema = z.enum(['inherit', 'on', 'off']);
const projectId = desktopBrowserProjectIdSchema;
export const desktopBrowserExtensionRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ projectId, action: z.literal('get') }),
  z.strictObject({ projectId, action: z.literal('import') }),
  z.strictObject({ projectId, action: z.literal('default'), enabled: z.boolean() }),
  z.strictObject({
    projectId,
    action: z.literal('project'),
    mode: desktopBrowserExtensionModeSchema,
  }),
]);
export const desktopBrowserExtensionStateSchema = z.strictObject({
  version: z.string().max(64).nullable(),
  defaultEnabled: z.boolean(),
  projectMode: desktopBrowserExtensionModeSchema,
  startupEnabled: z.boolean(),
  restartRequired: z.boolean(),
  runtime: z.enum(['not-loaded', 'loaded', 'failed']),
});
export type DesktopBrowserExtensionRequest = z.infer<typeof desktopBrowserExtensionRequestSchema>;
export type DesktopBrowserExtensionState = z.infer<typeof desktopBrowserExtensionStateSchema>;
