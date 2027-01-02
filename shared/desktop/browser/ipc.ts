/**
 * @file 定义桌面浏览器 IPC 通道名、命令契约与渲染进程桥接接口。
 * @implementation 隔离桌面浏览器 IPC 通道常量、命令联合 Schema 及 DesktopBrowserBridge 类型定义。声明带会话地址的后台页回收命令。
 * @updated 2027-01-02T13:19:51+08:00
 */
import { z } from 'zod';
import {
  desktopBrowserProjectIdSchema,
  desktopBrowserUrlSchema,
  type DesktopBrowserDownloadPreview,
  type DesktopBrowserLayout,
  type DesktopBrowserState,
} from './state.js';

export const desktopBrowserChannels = {
  layout: 'browser:layout',
  command: 'browser:command',
  readDownload: 'browser:read-download',
  state: 'browser:state',
} as const;

export const desktopBrowserCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({
    projectId: desktopBrowserProjectIdSchema,
    action: z.literal(['state', 'reload', 'back', 'forward', 'new-tab', 'open-download-directory']),
  }),
  z.strictObject({
    projectId: desktopBrowserProjectIdSchema,
    action: z.literal(['take', 'release']),
    tabId: z.uuid().optional(),
  }),
  z.strictObject({
    projectId: desktopBrowserProjectIdSchema,
    action: z.literal('release-wave-tab'),
    tabId: z.uuid(),
    url: desktopBrowserUrlSchema,
  }),
  z.strictObject({
    projectId: desktopBrowserProjectIdSchema,
    action: z.literal(['select-tab', 'close-tab']),
    tabId: z.uuid(),
  }),
  z.strictObject({
    projectId: desktopBrowserProjectIdSchema,
    action: z.literal(['cancel-download', 'reveal-download', 'open-download']),
    downloadId: z.uuid(),
  }),
  z.strictObject({
    projectId: desktopBrowserProjectIdSchema,
    action: z.literal(['navigate', 'open-tab', 'open-external']),
    url: desktopBrowserUrlSchema,
  }),
]);

export type DesktopBrowserCommand = z.infer<typeof desktopBrowserCommandSchema>;
export type DesktopBrowserAction = DesktopBrowserCommand['action'];

export interface DesktopBrowserBridge {
  layout(
    projectId: DesktopBrowserLayout['projectId'],
    bounds: DesktopBrowserLayout['bounds'],
    slots?: DesktopBrowserLayout['slots'],
  ): void;
  command(
    projectId: DesktopBrowserCommand['projectId'],
    action: DesktopBrowserAction,
    value?: string,
    expectedUrl?: string,
  ): Promise<void>;
  readDownload(projectId: string, downloadId: string): Promise<DesktopBrowserDownloadPreview>;
  subscribe(callback: (state: DesktopBrowserState) => void): () => void;
}
