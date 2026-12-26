/**
 * @file 定义桌面浏览器状态、布局、命令、下载预览与访问控制 IPC 契约。
 * @implementation 维护协议版本、默认 URL、地址解析、IPC 通道常量、下载预览 MIME 映射与桌面桥接接口。
 * @updated 2026-12-26T06:10:00-06:00
 */
import { z } from 'zod';

export const desktopBrowserProtocolVersion = 2;
export const desktopBrowserDefaultUrl = 'https://gemini.google.com/app';

export function resolveDesktopBrowserInput(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  const looksLikeHost =
    !/\s/.test(value) &&
    (/^localhost(?::\d+)?(?:\/|$)/i.test(value) ||
      /^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/|$)/.test(value) ||
      /^[^\s/]+\.[^\s/]+/.test(value));
  if (looksLikeHost) return `https://${value}`;
  return `https://www.google.com/search?q=${encodeURIComponent(value)}`;
}

export const desktopBrowserChannels = {
  layout: 'browser:layout',
  command: 'browser:command',
  readDownload: 'browser:read-download',
  state: 'browser:state',
} as const;

export const desktopBrowserProjectIdSchema = z.uuid();
export const desktopBrowserRequestIdSchema = z.uuid();
export const desktopBrowserUrlSchema = z
  .string()
  .max(16_384)
  .refine((value) => {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  }, '请输入 HTTP 或 HTTPS 网页地址。');

export const desktopBrowserBoundsSchema = z.strictObject({
  x: z.number().finite().min(-1_000_000).max(1_000_000),
  y: z.number().finite().min(-1_000_000).max(1_000_000),
  width: z.number().finite().min(0).max(1_000_000),
  height: z.number().finite().min(0).max(1_000_000),
});

export const desktopBrowserSlotSchema = z.strictObject({
  tabId: z.uuid(),
  bounds: desktopBrowserBoundsSchema,
});

export const MAX_DESKTOP_BROWSER_LIVE_SLOTS = 9;

export const desktopBrowserLayoutSchema = z.strictObject({
  projectId: desktopBrowserProjectIdSchema,
  bounds: desktopBrowserBoundsSchema.nullable(),
  slots: z.array(desktopBrowserSlotSchema).max(MAX_DESKTOP_BROWSER_LIVE_SLOTS).optional(),
});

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

export const desktopBrowserDownloadSchema = z.strictObject({
  id: z.uuid(),
  filename: z.string(),
  path: z.string(),
  receivedBytes: z.number().nonnegative(),
  totalBytes: z.number().nonnegative(),
  status: z.enum(['progressing', 'completed', 'cancelled', 'interrupted']),
  error: z.string().optional(),
});
export type DesktopBrowserDownload = z.infer<typeof desktopBrowserDownloadSchema>;

export const browserDownloadPreviewMaxBytes = 16 * 1024 * 1024;
const browserDownloadPreviewTypes = new Map([
  ['pdf', 'application/pdf'],
  ['xls', 'application/vnd.ms-excel'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['avif', 'image/avif'],
  ['txt', 'text/plain'],
  ['log', 'text/plain'],
  ['csv', 'text/csv'],
  ['md', 'text/markdown'],
  ['markdown', 'text/markdown'],
  ['json', 'application/json'],
]);

export function browserDownloadPreviewMime(filename: string): string | undefined {
  const extension = /\.([^.\/\\]+)$/u.exec(filename)?.[1];
  return extension ? browserDownloadPreviewTypes.get(extension.toLowerCase()) : undefined;
}

export const desktopBrowserReadDownloadSchema = z.strictObject({
  projectId: desktopBrowserProjectIdSchema,
  downloadId: z.uuid(),
});
export const desktopBrowserDownloadPreviewSchema = z.strictObject({
  name: z.string(),
  mimeType: z.string(),
  bytes: z
    .instanceof(ArrayBuffer)
    .refine((value) => value.byteLength <= browserDownloadPreviewMaxBytes),
});
export type DesktopBrowserDownloadPreview = z.infer<typeof desktopBrowserDownloadPreviewSchema>;

export const desktopBrowserStateSchema = z.strictObject({
  projectId: desktopBrowserProjectIdSchema,
  tabs: z.array(
    z.strictObject({
      id: z.uuid(),
      title: z.string(),
      url: z.string(),
      control: z.boolean().optional(),
    }),
  ),
  activeTabId: z.uuid().nullable(),
  agentTabId: z.uuid().nullable(),
  transferring: z.boolean(),
  url: z.union([z.literal(''), desktopBrowserUrlSchema]),
  title: z.string(),
  control: z.boolean(),
  busy: z.boolean(),
  downloads: z.array(desktopBrowserDownloadSchema).optional(),
  downloadDirectory: z.string().optional(),
});

export const desktopBrowserAccessUpdateSchema = z.strictObject({
  enabled: z.boolean(),
  revision: z.uuid().nullable(),
});
export const desktopBrowserAccessStateSchema = desktopBrowserAccessUpdateSchema.extend({
  available: z.boolean(),
});
export type DesktopBrowserAccessUpdate = z.infer<typeof desktopBrowserAccessUpdateSchema>;
export type DesktopBrowserAccessState = z.infer<typeof desktopBrowserAccessStateSchema>;

export type DesktopBrowserSlot = z.infer<typeof desktopBrowserSlotSchema>;
export type DesktopBrowserLayout = z.infer<typeof desktopBrowserLayoutSchema>;
export type DesktopBrowserCommand = z.infer<typeof desktopBrowserCommandSchema>;
export type DesktopBrowserAction = DesktopBrowserCommand['action'];
export type DesktopBrowserState = z.infer<typeof desktopBrowserStateSchema>;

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
  ): Promise<void>;
  readDownload(projectId: string, downloadId: string): Promise<DesktopBrowserDownloadPreview>;
  subscribe(callback: (state: DesktopBrowserState) => void): () => void;
}
