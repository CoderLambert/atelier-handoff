/**
 * @file 实现 Atelier 生成式 UI 卡片的白名单动作执行器。
 * @implementation 对 send_reply、copy_text、open_url、open_file 做运行期协议与路径安全校验，支持表单必填校验、纯 UI 状态过滤与提交防连点保护。
 * @updated 2026-12-10T08:05:00-08:00
 */
import type { ActionHandler, StateModel } from '@json-render/core';
import { isValidPanelAction } from '@shared/actions';
import {
  createTicketDraftActionParamsSchema,
  isSafeHttpUrl,
  isSafeProjectRelativePath,
  openPanelActionParamsSchema,
  type AtelierUiSpec,
  type CreateTicketDraftActionParams,
  type UiPanelActionTarget,
} from '@shared/ui-catalog';

export const DEFAULT_REPLY_COOLDOWN_MS = 1200;

const FORM_COMPONENT_TYPES = new Set([
  'Input',
  'Textarea',
  'Select',
  'Switch',
  'CheckboxGroup',
  'RadioGroup',
]);
const UI_ONLY_COMPONENT_TYPES = new Set(['Tabs', 'Accordion']);

export interface UiActionNotice {
  tone: 'info' | 'success' | 'warning' | 'danger';
  message: string;
}

export interface UiFormValidationResult {
  valid: boolean;
  missingLabels: string[];
}

export interface UiCardActionContext {
  disabled: boolean;
  canOpenFile: boolean;
  canOpenPanel?: boolean;
  canCreateTicketDraft?: boolean;
  getState: () => StateModel;
  uiOnlyStateKeys?: ReadonlySet<string>;
  validateForm?: () => UiFormValidationResult;
  replyCooldownMs?: number;
  isReplyLocked?: () => boolean;
  onReplyDispatched?: () => void;
  onSendReply?: (text: string) => boolean | void;
  onOpenUrl?: (url: string) => void;
  onOpenFile?: (path: string) => boolean | void;
  onOpenPanel?: (target: UiPanelActionTarget, actionId?: string) => boolean | void;
  onCreateTicketDraft?: (draft: CreateTicketDraftActionParams) => boolean | void;
  onRejectedAction?: (event: { action: string; reason: string; params: unknown }) => void;
  onCopyText: (text: string) => Promise<boolean> | boolean;
  onNotify: (notice: UiActionNotice) => void;
  labels: {
    replySent: string;
    replyUnavailable: string;
    replyDuplicate?: string;
    formatRequiredMissing?: (fields: string[]) => string;
    copied: string;
    copyFailed: string;
    invalidUrl: string;
    urlOpened: string;
    filePathCopied: string;
    fileUnavailable: string;
    invalidFilePath: string;
    panelOpened?: string;
    panelUnavailable?: string;
    invalidPanelAction?: string;
    ticketDraftPrepared?: string;
    ticketDraftUnavailable?: string;
    invalidTicketDraft?: string;
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function extractBoundRootKey(propValue: unknown): string | undefined {
  const rec = asRecord(propValue);
  if (typeof rec.$bindState !== 'string') return undefined;
  const trimmed = rec.$bindState.replace(/^\/+/u, '');
  const rootKey = trimmed.split('/')[0]?.trim();
  return rootKey || undefined;
}

export function extractUiOnlyStateKeys(spec: AtelierUiSpec): ReadonlySet<string> {
  const tabBoundKeys = new Set<string>();
  const formBoundKeys = new Set<string>();

  for (const rawElement of Object.values(spec.elements ?? {})) {
    const el = asRecord(rawElement);
    const type = typeof el.type === 'string' ? el.type : '';
    const props = asRecord(el.props);
    if (UI_ONLY_COMPONENT_TYPES.has(type)) {
      const key = extractBoundRootKey(props.value);
      if (key) tabBoundKeys.add(key);
    } else if (FORM_COMPONENT_TYPES.has(type)) {
      const valueKey = extractBoundRootKey(props.value);
      if (valueKey) formBoundKeys.add(valueKey);
      const checkedKey = extractBoundRootKey(props.checked);
      if (checkedKey) formBoundKeys.add(checkedKey);
    }
  }

  return new Set([...tabBoundKeys].filter((key) => !formBoundKeys.has(key)));
}

function resolveStatePointer(state: StateModel, rawPath: string): unknown {
  const normalized = rawPath.replace(/^\/+/u, '').trim();
  if (!normalized) return undefined;
  const segments = normalized.split('/').filter(Boolean);
  let cursor: unknown = state;
  for (const segment of segments) {
    if (typeof cursor !== 'object' || cursor === null || Array.isArray(cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

export interface FormatReplyStateOptions {
  excludeKeys?: ReadonlySet<string>;
  includePaths?: readonly string[];
}

export function formatReplyWithState(
  message: string,
  state: StateModel,
  includeState?: boolean,
  options?: FormatReplyStateOptions,
): string {
  const trimmed = message.trim();
  if (!includeState) return trimmed;

  const filtered: Record<string, unknown> = {};
  if (options?.includePaths && options.includePaths.length > 0) {
    for (const rawPath of options.includePaths) {
      const normalized = rawPath.replace(/^\/+/u, '').trim();
      if (!normalized) continue;
      const value = resolveStatePointer(state, normalized);
      if (value !== undefined) {
        filtered[normalized] = value;
      }
    }
  } else {
    for (const [key, value] of Object.entries(state)) {
      if (value === undefined) continue;
      if (key.startsWith('_') || key.startsWith('$')) continue;
      if (options?.excludeKeys?.has(key)) continue;
      filtered[key] = value;
    }
  }

  if (Object.keys(filtered).length === 0) return trimmed;
  const payload = JSON.stringify(filtered, null, 2);
  return `${trimmed}\n\n\`\`\`json\n${payload}\n\`\`\``;
}

export function createUiActionHandlers(ctx: UiCardActionContext): Record<string, ActionHandler> {
  let localLockedUntil = 0;
  const cooldownMs = ctx.replyCooldownMs ?? DEFAULT_REPLY_COOLDOWN_MS;

  const recordRejected = (action: string, reason: string, params: unknown) => {
    if (ctx.onRejectedAction) {
      ctx.onRejectedAction({ action, reason, params });
    } else {
      console.warn(`[genui] blocked "${action}": ${reason}`, params);
    }
  };

  const runFormValidation = (): boolean => {
    if (!ctx.validateForm) return true;
    const result = ctx.validateForm();
    if (result.valid) return true;
    const message = ctx.labels.formatRequiredMissing
      ? ctx.labels.formatRequiredMissing(result.missingLabels)
      : result.missingLabels.length > 0
        ? `请先填写必填项：${result.missingLabels.join('、')}`
        : '请先填写表单中的必填项';
    ctx.onNotify({ tone: 'warning', message });
    return false;
  };

  return {
    validateForm: async () => {
      runFormValidation();
    },

    send_reply: async (rawParams) => {
      const params = asRecord(rawParams);
      const message = typeof params.message === 'string' ? params.message.trim() : '';
      if (!message) return;
      if (ctx.disabled || !ctx.onSendReply) {
        ctx.onNotify({ tone: 'warning', message: ctx.labels.replyUnavailable });
        return;
      }
      const locked = ctx.isReplyLocked ? ctx.isReplyLocked() : Date.now() < localLockedUntil;
      if (locked) {
        ctx.onNotify({
          tone: 'info',
          message: ctx.labels.replyDuplicate ?? ctx.labels.replySent,
        });
        return;
      }
      const includeState = params.includeState === true;
      if (includeState && !runFormValidation()) {
        return;
      }
      const includePaths = Array.isArray(params.statePaths)
        ? params.statePaths.filter(
            (item): item is string => typeof item === 'string' && Boolean(item.trim()),
          )
        : undefined;
      const finalText = formatReplyWithState(message, ctx.getState(), includeState, {
        excludeKeys: ctx.uiOnlyStateKeys,
        includePaths,
      });
      const accepted = ctx.onSendReply(finalText);
      if (accepted === false) {
        ctx.onNotify({ tone: 'warning', message: ctx.labels.replyUnavailable });
      } else {
        if (cooldownMs > 0) {
          localLockedUntil = Date.now() + cooldownMs;
        }
        ctx.onReplyDispatched?.();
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

    open_panel: async (rawParams) => {
      const parsed = openPanelActionParamsSchema.safeParse(rawParams);
      if (!parsed.success) {
        recordRejected('open_panel', 'invalid_params', rawParams);
        ctx.onNotify({
          tone: 'danger',
          message: ctx.labels.invalidPanelAction ?? 'Blocked invalid workbench panel action',
        });
        return;
      }
      const { target, actionId } = parsed.data;
      if (actionId && !isValidPanelAction(target, actionId)) {
        recordRejected('open_panel', 'invalid_panel_action', rawParams);
        ctx.onNotify({
          tone: 'danger',
          message: ctx.labels.invalidPanelAction ?? 'Blocked invalid workbench panel action',
        });
        return;
      }
      if (ctx.disabled || ctx.canOpenPanel === false || !ctx.onOpenPanel) {
        recordRejected('open_panel', 'unauthorized_or_unavailable', rawParams);
        ctx.onNotify({
          tone: 'warning',
          message: ctx.labels.panelUnavailable ?? 'Panel action unavailable',
        });
        return;
      }
      const handled = ctx.onOpenPanel(target, actionId);
      if (handled === false) {
        recordRejected('open_panel', 'rejected_by_host', rawParams);
        ctx.onNotify({
          tone: 'warning',
          message: ctx.labels.panelUnavailable ?? 'Panel action unavailable',
        });
        return;
      }
      ctx.onNotify({
        tone: 'info',
        message: ctx.labels.panelOpened ?? 'Opened workbench panel',
      });
    },

    create_ticket_draft: async (rawParams) => {
      const parsed = createTicketDraftActionParamsSchema.safeParse(rawParams);
      if (!parsed.success) {
        recordRejected('create_ticket_draft', 'invalid_params', rawParams);
        ctx.onNotify({
          tone: 'danger',
          message: ctx.labels.invalidTicketDraft ?? 'Blocked invalid Ticket draft parameters',
        });
        return;
      }
      if (ctx.disabled || ctx.canCreateTicketDraft === false || !ctx.onCreateTicketDraft) {
        recordRejected('create_ticket_draft', 'unauthorized_or_unavailable', rawParams);
        ctx.onNotify({
          tone: 'warning',
          message: ctx.labels.ticketDraftUnavailable ?? 'Ticket draft unavailable',
        });
        return;
      }
      const handled = ctx.onCreateTicketDraft(parsed.data);
      if (handled === false) {
        recordRejected('create_ticket_draft', 'rejected_by_host', rawParams);
        ctx.onNotify({
          tone: 'warning',
          message: ctx.labels.ticketDraftUnavailable ?? 'Ticket draft unavailable',
        });
        return;
      }
      ctx.onNotify({
        tone: 'success',
        message: ctx.labels.ticketDraftPrepared ?? 'Prepared Ticket draft for review',
      });
    },
  };
}
