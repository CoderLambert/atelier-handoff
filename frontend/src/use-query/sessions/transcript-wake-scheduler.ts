/**
 * @file 合并会话窗口的 SSE 唤醒。
 * @implementation 每个查询客户端以焦点帧和固定 150ms 批次调度待唤醒范围。
 * @updated 2027-01-01T16:17:27+08:00
 */
import type { Query } from '@tanstack/react-query';

export type TranscriptVisibility = 'focused' | 'visible' | 'hidden';
type VisiblePriority = Exclude<TranscriptVisibility, 'hidden'>;
const backgroundInterval = 150;
const nodeFrameInterval = 16;

function scheduleFrame(flush: () => void): () => void {
  if (
    typeof globalThis.requestAnimationFrame !== 'function' ||
    typeof globalThis.cancelAnimationFrame !== 'function'
  ) {
    const timer = setTimeout(flush, nodeFrameInterval);
    return () => clearTimeout(timer);
  }
  const frame = globalThis.requestAnimationFrame(flush);
  const timer = setTimeout(flush, backgroundInterval);
  return () => {
    globalThis.cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}

type WakeBatch = {
  pending: Set<Query>;
  cancel?: () => void;
};

export class TranscriptWakeScheduler {
  private readonly batches: Record<VisiblePriority, WakeBatch> = {
    focused: { pending: new Set() },
    visible: { pending: new Set() },
  };
  private readonly observers = new WeakMap<Query, Map<symbol, TranscriptVisibility>>();

  constructor(private readonly wake: (query: Query) => void) {}

  visibility(query: Query): TranscriptVisibility {
    const observers = this.observers.get(query);
    if (!observers?.size) return 'focused';
    let visibility: TranscriptVisibility = 'hidden';
    for (const entry of observers.values()) {
      if (entry === 'focused') return entry;
      if (entry === 'visible') visibility = entry;
    }
    return visibility;
  }

  setVisibility(query: Query, observer: symbol, visibility?: TranscriptVisibility) {
    const before = this.visibility(query);
    const observers = this.observers.get(query) ?? new Map<symbol, TranscriptVisibility>();
    if (visibility) observers.set(observer, visibility);
    else observers.delete(observer);
    if (observers.size) this.observers.set(query, observers);
    else this.observers.delete(query);
    const after = this.visibility(query);
    if (after === before) return;
    const pending = this.discard(query);
    if (!query.isActive()) return;
    if (after === 'focused' && visibility === 'focused') {
      this.wake(query);
    } else if (pending) {
      this.enqueue(query);
    }
  }

  enqueue(query: Query) {
    const priority = this.visibility(query);
    if (priority === 'hidden' || !query.isActive()) return;
    const batch = this.batches[priority];
    batch.pending.add(query);
    if (batch.cancel) return;
    const flush = () => {
      batch.cancel?.();
      batch.cancel = undefined;
      const pending = [...batch.pending];
      batch.pending.clear();
      for (const item of pending) {
        if (item.isActive() && this.visibility(item) === priority) this.wake(item);
      }
    };
    if (priority === 'focused') {
      batch.cancel = scheduleFrame(flush);
    } else {
      const timer = setTimeout(flush, backgroundInterval);
      batch.cancel = () => clearTimeout(timer);
    }
  }

  discard(query: Query) {
    let removed = false;
    for (const batch of Object.values(this.batches)) {
      if (!batch.pending.delete(query)) continue;
      removed = true;
      if (!batch.pending.size) {
        batch.cancel?.();
        batch.cancel = undefined;
      }
    }
    return removed;
  }
}
