/**
 * @file 构建长会话提问目录与上下轮次跳转索引的纯逻辑。
 * @implementation 从会话消息列表提取用户提问摘要，提供上一条/下一条索引计算与展示文案格式化。
 * @updated 2027-01-01T12:00:00+08:00
 */
import type { Message } from '@shared/types';

export interface TurnOutlineItem {
  readonly id: string;
  readonly index: number;
  readonly preview: string;
  readonly createdAt: string;
}

const PREVIEW_MAX_LENGTH = 72;

function summarizePromptText(text: string): string {
  const normalized = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^>\s?/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return '';
  if (normalized.length <= PREVIEW_MAX_LENGTH) return normalized;
  return `${normalized.slice(0, PREVIEW_MAX_LENGTH - 1)}…`;
}

export function buildTurnOutlineItems(
  messages: readonly Pick<Message, 'id' | 'role' | 'text' | 'createdAt'>[],
): TurnOutlineItem[] {
  const items: TurnOutlineItem[] = [];
  for (const message of messages) {
    if (message.role !== 'user') continue;
    items.push({
      id: message.id,
      index: items.length + 1,
      preview: summarizePromptText(message.text),
      createdAt: message.createdAt,
    });
  }
  return items;
}

export function adjacentTurnIndex(
  currentIndex: number,
  total: number,
  direction: -1 | 1,
): number | undefined {
  if (total <= 0) return undefined;
  const clamped = Math.min(Math.max(currentIndex, 0), total - 1);
  const next = clamped + direction;
  if (next < 0 || next >= total) return undefined;
  return next;
}

export function formatTurnIndex(index: number): string {
  return `#${index}`;
}

export function formatTurnCounter(current: number, total: number): string {
  return `${current}/${total}`;
}
