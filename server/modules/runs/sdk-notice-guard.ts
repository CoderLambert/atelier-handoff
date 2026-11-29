/**
 * @file 限制单次运行中未知 SDK 通知事件的持久化频率并在终态汇总。
 * @implementation 静默过滤高频状态与思考令牌事件，仅在当前运行内存中按类型计数并限频，终态输出单条汇总。
 * @updated 2026-11-29T19:30:00+08:00
 */

export type SdkNoticeSummary = {
  type: 'suppressed_summary';
  subtype: null;
  suppressedTotal: number;
  suppressedTypes: number;
  counts: Record<string, number>;
};

const DEFAULT_MAX_PER_KEY = 3;

function isIgnoredNotice(type: string, subtype: string | null): boolean {
  if (type === 'system' && subtype === 'status') return true;
  if (type === 'thinking_tokens' || subtype === 'thinking_tokens') return true;
  return false;
}

function noticeKey(type: string, subtype: string | null): string {
  return subtype ? `${type}:${subtype}` : type;
}

export class SdkNoticeGuard {
  private readonly counts = new Map<string, number>();
  private readonly maxPerKey: number;

  constructor(options: { maxPerKey?: number } = {}) {
    this.maxPerKey = Math.max(0, options.maxPerKey ?? DEFAULT_MAX_PER_KEY);
  }

  /**
   * Returns true when this unknown SDK event should be persisted as a full `sdk.notice`.
   * Filtered noise events and excess events only update in-memory state (never DB or SSE).
   */
  allow(type: string, subtype: string | null = null): boolean {
    if (isIgnoredNotice(type, subtype)) return false;
    const key = noticeKey(type, subtype);
    const next = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, next);
    return next <= this.maxPerKey;
  }

  /**
   * Produces a single terminal summary payload if any unknown events were suppressed during the run.
   */
  summarize(): SdkNoticeSummary | null {
    const counts: Record<string, number> = {};
    let suppressedTotal = 0;
    let suppressedTypes = 0;
    for (const [key, seen] of this.counts) {
      const suppressed = seen - this.maxPerKey;
      if (suppressed > 0) {
        counts[key] = suppressed;
        suppressedTotal += suppressed;
        suppressedTypes += 1;
      }
    }
    if (suppressedTotal === 0) return null;
    return {
      type: 'suppressed_summary',
      subtype: null,
      suppressedTotal,
      suppressedTypes,
      counts,
    };
  }
}
