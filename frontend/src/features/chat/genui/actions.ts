/**
 * @file 实现 Atelier 生成式 UI 卡片的白名单动作执行器。
 * @implementation 对 send_reply、copy_text、open_url、open_file 做运行期协议与路径安全校验，并将反馈与会话交互安全桥接到工作台。
 * @updated 2026-12-10T02:22:00-08:00
 */
import type { ActionHandler, StateModel } from '@json-render/core';
import { isSafeHttpUrl, isSafeProjectRelativePath } from '@shared/ui-catalog';

export interface UiActionNotice {
  tone: 'info' | 'success' | 'warning' | 'danger';
  message: string;
}

export interface UiCardActionContext {
  disabled: boolean;
  canOpenFile: boolean;
  getState: () => StateModel;
  onSendReply?: (text: string) => boolean | void;
  onOpenUrl?: (url: string) => void;
  onOpenFile?: (path: string) => boolean | void;
  onCopyText: (text: string) => Promise<boolean> | boolean;
  onNotify: (notice: UiActionNotice) => void;
  labels: {
    replySent: string;
    replyUnavailable: string;
    copied: string;
    copyFailed: string;
    invalidUrl: string;
    urlOpened: string;
    filePathCopied: string;
    fileUnavailable: string;
    invalidFilePath: string;
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function formatReplyWithState(
  message: string,
  state: StateModel,
  includeState?: boolean,
): string {
  const trimmed = message.trim();
  if (!includeState) return trimmed;
  const entries = Object.entries(state).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return trimmed;
  const payload = JSON.stringify(Object.fromEntries(entries), null, 2);
  return `${trimmed}\n\n\`\`\`json\n${payload}\n\`\`\``;
}

export function createUiActionHandlers(ctx: UiCardActionContext): Record<string, ActionHandler> {
  return {
    send_reply: async (rawParams) => {
      const params = asRecord(rawParams);
      const message = typeof params.message === 'string' ? params.message.trim() : '';
      if (!message) return;
      if (ctx.disabled || !ctx.onSendReply) {
        ctx.onNotify({ tone: 'warning', message: ctx.labels.replyUnavailable });
        return;
      }
      const includeState = params.includeState === true;
      const finalText = formatReplyWithState(message, ctx.getState(), includeState);
      const accepted = ctx.onSendReply(finalText);
      if (accepted === false) {
        ctx.onNotify({ tone: 'warning', message: ctx.labels.replyUnavailable });
      } else {
        ctx.onNotify({ tone: 'success', message: ctx.labels.replySent });
      }
    },

    copy_text: async (rawParams) => {
      const params = asRecord(rawParams);
      const text = typeof params.text === 'string' ? params.text : '';
      if (!text) return;
      const ok = await ctx.onCopyText(text);
      const label =
        typeof params.label === 'string' && params.label.trim() ? params.label.trim() : '';
      ctx.onNotify(
        ok
          ? {
              tone: 'success',
              message: label ? `${ctx.labels.copied}：${label}` : ctx.labels.copied,
            }
          : { tone: 'danger', message: ctx.labels.copyFailed },
      );
    },

    open_url: async (rawParams) => {
      const params = asRecord(rawParams);
      const url = typeof params.url === 'string' ? params.url.trim() : '';
      if (!isSafeHttpUrl(url)) {
        ctx.onNotify({ tone: 'danger', message: ctx.labels.invalidUrl });
        return;
      }
      if (ctx.onOpenUrl) {
        ctx.onOpenUrl(url);
      } else if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      ctx.onNotify({ tone: 'info', message: ctx.labels.urlOpened });
    },

    open_file: async (rawParams) => {
      const params = asRecord(rawParams);
      const path = typeof params.path === 'string' ? params.path.trim() : '';
      if (!isSafeProjectRelativePath(path)) {
        ctx.onNotify({ tone: 'danger', message: ctx.labels.invalidFilePath });
        return;
      }
      if (!ctx.canOpenFile) {
        ctx.onNotify({ tone: 'warning', message: ctx.labels.fileUnavailable });
        return;
      }
      if (ctx.onOpenFile) {
        const handled = ctx.onOpenFile(path);
        if (handled !== false) return;
      }
      const ok = await ctx.onCopyText(path);
      ctx.onNotify(
        ok
          ? { tone: 'info', message: `${ctx.labels.filePathCopied}：${path}` }
          : { tone: 'danger', message: ctx.labels.copyFailed },
      );
    },
  };
}
