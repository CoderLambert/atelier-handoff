/**
 * @file 提供 Telegram 回调载荷编解码、消息形态判定与 grammY 错误格式化辅助函数。
 * @implementation 抽离无状态纯函数，供 TelegramAdapter 处理按钮回调、私聊文本判定、AbortSignal 适配及错误文案映射。
 * @updated 2026-12-25T11:30:00-08:00
 */
import { GrammyError, HttpError, type Bot } from 'grammy/web';
import type { Message } from 'grammy/types';
import type { ProjectChoice, TaskChoice } from '../types.mjs';
import { ORDINARY_TEXT_FIELDS, type TelegramClientOptions } from './types.mjs';

export function isOrdinaryText(message: Message, text: string): boolean {
  const { entities } = message;
  return (
    !text.startsWith('/') &&
    Object.keys(message).every((field) => ORDINARY_TEXT_FIELDS.has(field)) &&
    (entities === undefined ||
      (Array.isArray(entities) &&
        entities.every(
          (entity) => typeof entity?.type === 'string' && entity.type !== 'bot_command',
        )))
  );
}

export function encodeChoice(choice: ProjectChoice): string {
  if (choice.kind === 'project') return `at:p:${choice.projectId}`;
  return choice.kind === 'assistant' ? 'at:a' : `at:l:${choice.offset}`;
}

export function encodeTaskChoice(choice: TaskChoice): string {
  if (choice.kind === 'list') return `as:l:${choice.offset}`;
  const prefix = {
    view: 'v',
    run: 'r',
    toggle: 'p',
    history: 'h',
    edit: 'e',
    exportLog: 'f',
  }[choice.kind];
  return `as:${prefix}:${choice.taskId}`;
}

export function decodeTaskChoice(data: string): TaskChoice | undefined {
  const offset = /^as:l:(\d{1,9})$/u.exec(data)?.[1];
  if (offset) return { kind: 'list', offset: Number(offset) };
  const match = /^as:([vrphef]):([a-zA-Z0-9_-]{1,56})$/u.exec(data);
  if (!match) return undefined;
  const [, code, taskId] = match;
  if (!taskId) return undefined;
  if (code === 'v') return { kind: 'view', taskId };
  if (code === 'r') return { kind: 'run', taskId };
  if (code === 'p') return { kind: 'toggle', taskId };
  if (code === 'h') return { kind: 'history', taskId };
  if (code === 'e') return { kind: 'edit', taskId };
  if (code === 'f') return { kind: 'exportLog', taskId };
  return undefined;
}

export function decodeChoice(data: string): ProjectChoice | undefined {
  if (data === 'at:a') return { kind: 'assistant' };
  const projectId = /^at:p:([a-zA-Z0-9_-]{1,59})$/u.exec(data)?.[1];
  if (projectId) return { kind: 'project', projectId };
  const offset = /^at:l:(\d{1,9})$/u.exec(data)?.[1];
  if (offset) return { kind: 'page', offset: Number(offset) };
}

type GrammyAbortSignal = NonNullable<Parameters<Bot['api']['getUpdates']>[1]>;

// The grammY Web runtime uses native signals; its published declarations use the Node shim.
function isGrammyAbortSignal(signal: unknown): signal is GrammyAbortSignal {
  return signal instanceof AbortSignal;
}

export function webSignal(signal: AbortSignal): GrammyAbortSignal {
  if (!isGrammyAbortSignal(signal)) {
    throw new TypeError('Expected an AbortSignal instance.');
  }
  return signal;
}

export function formatGrammyError(
  error: unknown,
  translate: TelegramClientOptions['translate'],
): string {
  if (error instanceof GrammyError) {
    if (error.error_code === 409) {
      return translate('host.channels.telegramConflict');
    }
    if (error.error_code === 401) {
      return translate('host.channels.telegramAuthentication', { code: error.error_code });
    }
    return translate('host.channels.telegramApi', { code: error.error_code });
  }
  if (error instanceof HttpError && error.error instanceof Error) {
    // Chromium's stable error code is useful. The original message may include the API URL.
    const code = /net::(ERR_[A-Z0-9_]+)/u.exec(error.error.message)?.[1];
    if (code?.startsWith('ERR_CERT') || code?.startsWith('ERR_SSL'))
      return translate('host.channels.telegramCertificate', { code });
    if (code) return translate('host.channels.telegramNetworkCode', { code });
  }
  if (error instanceof Error && /\btimed out\b/iu.test(error.message))
    return translate('host.channels.telegramTimeout');
  return translate('host.channels.telegramNetwork');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export function sanitizeTelegramError(error: unknown, token?: string): string {
  let message = error instanceof Error ? error.message : String(error);
  const trimmedToken = token?.trim();
  if (trimmedToken) {
    const encodedOnce = encodeURIComponent(trimmedToken);
    const encodedTwice = encodeURIComponent(encodedOnce);
    const jsonEscaped = trimmedToken.replace(/:/gu, '\\u003a');
    const variants = new Set([trimmedToken, encodedOnce, encodedTwice, jsonEscaped]);
    const colonIdx = trimmedToken.indexOf(':');
    if (colonIdx > 0) {
      const secret = trimmedToken.slice(colonIdx + 1);
      if (secret.length >= 16) {
        variants.add(secret);
        variants.add(encodeURIComponent(secret));
      }
    }
    for (const variant of variants) {
      if (!variant) continue;
      message = message.replace(new RegExp(escapeRegExp(variant), 'giu'), '[REDACTED]');
    }
  }
  message = message.replace(/\/bot\d+(?::|%3A|%253A|\\u003a)[A-Za-z0-9_-]+/giu, '/bot[REDACTED]');
  message = message.replace(
    /\bbot\d+(?::|%3A|%253A|\\u003a)[A-Za-z0-9_-]{16,}/giu,
    'bot[REDACTED]',
  );
  return message;
}
