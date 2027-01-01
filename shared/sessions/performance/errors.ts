/**
 * @file 定义会话分页与续读的结构化错误代码。
 * @implementation 前端可据代码选择本地化、重建或权限撤销后的缓存清理。
 * @updated 2027-01-01T03:07:24+08:00
 */
import { z } from 'zod';
import type { UiLocale } from '#shared/i18n/locale.js';

export const transcriptErrorCodeSchema = z.enum([
  'SESSION_TRANSCRIPT_UNAVAILABLE',
  'SESSION_TRANSCRIPT_TARGET_UNAVAILABLE',
  'SESSION_TRANSCRIPT_CURSOR_EXPIRED',
  'SESSION_TRANSCRIPT_CONTENT_CHANGED',
  'SESSION_TRANSCRIPT_NOT_READY',
]);

export type TranscriptErrorCode = z.infer<typeof transcriptErrorCodeSchema>;

export const transcriptErrorMessages = {
  SESSION_TRANSCRIPT_UNAVAILABLE: {
    'zh-CN': '会话内容当前不可用。',
    en: 'Session content is unavailable.',
  },
  SESSION_TRANSCRIPT_TARGET_UNAVAILABLE: {
    'zh-CN': '这条会话记录当前不可用。',
    en: 'This session entry is unavailable.',
  },
  SESSION_TRANSCRIPT_CURSOR_EXPIRED: {
    'zh-CN': '会话读取位置已失效，正在重新加载。',
    en: 'The session position expired. Reloading.',
  },
  SESSION_TRANSCRIPT_CONTENT_CHANGED: {
    'zh-CN': '内容已更新，请重新打开。',
    en: 'Content changed. Reopen it to continue.',
  },
  SESSION_TRANSCRIPT_NOT_READY: {
    'zh-CN': '会话内容暂未就绪，请稍后重试。',
    en: 'Session content is still preparing. Try again shortly.',
  },
} satisfies Record<TranscriptErrorCode, Record<UiLocale, string>>;
