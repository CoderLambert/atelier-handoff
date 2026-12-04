/**
 * @file 限制单次运行中未知 SDK 通知事件的持久化频率并在终态汇总。
 * @implementation 静默过滤高频状态与思考令牌事件，仅在当前运行内存中按类型与总量双上限限频，终态输出单条有界汇总。
 * @updated 2026-11-29T20:15:00+08:00
 */

export type SdkNoticeSummary = {
  type: 'suppressed_summary';
  subtype: null;
  suppressedTotal: number;
  suppressedTypes: number;
  counts: Record<string, number>;
  overflowSuppressed?: number;
};

const DEFAULT_MAX_PER_KEY = 3;
const DEFAULT_MAX_TOTAL_PERSISTED = 15;
const DEFAULT_MAX_TRACKED_KEYS = 32;

function isIgnoredNotice(type: string, subtype: string | null): boolean {
  if (type === 'system' && subtype === 'status') return true;
  if (type === 'thinking_tokens' || subtype === 'thinking_tokens') return true;
  return false;
}

const MAX_KEY_PART_LENGTH = 64;

function trimPart(value: string): string {
  return value.length > MAX_KEY_PART_LENGTH ? value.slice(0, MAX_KEY_PART_LENGTH) : value;
}

export function sanitizeSdkNotice(type: string, subtype: string | null) {
  return {
    type: trimPart(type),
    subtype: subtype ? trimPart(subtype) : null,
  };
}

function noticeKey(type: string, subtype: string | null): string {
  const head = trimPart(type);
  return subtype ? `${head}:${trimPart(subtype)}` : head;
}

export class SdkNoticeGuard {
  private readonly persistedByKey = new Map<string, number>();
  private readonly suppressedByKey = new Map<string, number>();
  private persistedTotal = 0;
  private suppressedTotal = 0;
  private overflowSuppressed = 0;
  private readonly maxPerKey: number;
  private readonly maxTotalPersisted: number;
  private readonly maxTrackedKeys: number;

  constructor(
    options: { maxPerKey?: number; maxTotalPersisted?: number; maxTrackedKeys?: number } = {},
  ) {
    this.maxPerKey = Math.max(0, options.maxPerKey ?? DEFAULT_MAX_PER_KEY);
    this.maxTotalPersisted = Math.max(0, options.maxTotalPersisted ?? DEFAULT_MAX_TOTAL_PERSISTED);
    this.maxTrackedKeys = Math.max(0, options.maxTrackedKeys ?? DEFAULT_MAX_TRACKED_KEYS);
  }

  /**
   * Returns true when this unknown SDK event should be persisted as a full `sdk.notice`.
   * Filtered noise events and excess events only update bounded in-memory state (never DB or SSE).
   */
  allow(type: string, subtype: string | null = null): boolean {
    if (isIgnoredNotice(type, subtype)) return false;
    const key = noticeKey(type, subtype);
    const keyPersisted = this.persistedByKey.get(key) ?? 0;

    if (
      this.persistedTotal < this.maxTotalPersisted &&
      keyPersisted < this.maxPerKey &&
      (this.persistedByKey.has(key) || this.persistedByKey.size < this.maxTrackedKeys)
    ) {
      this.persistedByKey.set(key, keyPersisted + 1);
      this.persistedTotal += 1;
      return true;
    }

    this.suppressedTotal += 1;
    if (this.suppressedByKey.has(key) || this.suppressedByKey.size < this.maxTrackedKeys) {
      this.suppressedByKey.set(key, (this.suppressedByKey.get(key) ?? 0) + 1);
    } else {
      this.overflowSuppressed += 1;
    }
    return false;
  }

  /**
   * Produces a single bounded terminal summary payload if any unknown events were suppressed.
   */
  summarize(): SdkNoticeSummary | null {
    if (this.suppressedTotal === 0) return null;
    const counts: Record<string, number> = {};
    for (const [key, count] of this.suppressedByKey) {
      counts[key] = count;
    }
    return {
      type: 'suppressed_summary',
      subtype: null,
      suppressedTotal: this.suppressedTotal,
      suppressedTypes: this.suppressedByKey.size,
      counts,
      ...(this.overflowSuppressed > 0 ? { overflowSuppressed: this.overflowSuppressed } : {}),
    };
  }
}
