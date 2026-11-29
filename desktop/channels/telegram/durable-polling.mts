/**
 * @file 在持久准入后才确认 Telegram 更新。
 * @implementation 串行重试原批，清除空批或过期的确认位置；网络超时、响应校验和错误分类由调用方负责。
 * @updated 2026-11-30T02:04:20+08:00
 */
import { setTimeout as delay } from 'node:timers/promises';
import type { Update } from 'grammy/types';

type UpdateWithId = Readonly<Pick<Update, 'update_id'>>;

export interface TelegramPollingOptions<T extends UpdateWithId = Update> {
  signal: AbortSignal;
  /** Perform one cancellable long poll and validate its response. Omit offset when undefined. */
  fetchUpdates(offset: number | undefined, signal: AbortSignal): Promise<readonly T[]>;
  /** Resolve only after the whole batch is durable. Retries may replay an already committed batch. */
  admitBatch(updates: readonly T[]): Promise<void>;
  /** Map a fetch/admission error to milliseconds, or return null to propagate it. */
  retryDelay(error: unknown): number | null;
  /** Clock in milliseconds, defaulting to Date.now. */
  now?(): number;
  /** Override the default abortable retry timer. Must honor the signal. */
  waitForRetry?(milliseconds: number, signal: AbortSignal): Promise<void>;
}

const updateRetentionMs = 24 * 60 * 60 * 1000;

function nextOffset(updates: readonly UpdateWithId[]): number {
  let maxId = 0;
  for (const { update_id: id } of updates) {
    if (!Number.isSafeInteger(id) || id <= 0 || id >= Number.MAX_SAFE_INTEGER) {
      throw new RangeError('Invalid Telegram update ID for polling offset');
    }
    maxId = Math.max(maxId, id);
  }
  return maxId + 1;
}

async function waitWithTimer(milliseconds: number, signal: AbortSignal): Promise<void> {
  await delay(milliseconds, undefined, { signal });
}

/** One poller per Bot is the caller's responsibility. A fresh invocation starts without an offset. */
export async function runTelegramPolling<T extends UpdateWithId>({
  signal,
  fetchUpdates,
  admitBatch,
  retryDelay,
  now = Date.now,
  waitForRetry = waitWithTimer,
}: TelegramPollingOptions<T>): Promise<void> {
  let cursor: { offset: number; requestedAt: number } | undefined;

  async function retry(error: unknown): Promise<void> {
    if (signal.aborted) return;
    const milliseconds = retryDelay(error);
    if (signal.aborted) return;
    if (milliseconds === null) throw error;
    if (!Number.isFinite(milliseconds) || milliseconds < 0 || milliseconds > 2_147_483_647) {
      throw new RangeError('Invalid Telegram polling retry delay');
    }
    try {
      await waitForRetry(milliseconds, signal);
    } catch (waitError) {
      if (!signal.aborted) throw waitError;
    }
  }

  while (!signal.aborted) {
    const requestedAt = now();
    if (cursor) {
      const age = requestedAt - cursor.requestedAt;
      // Use the request start, not the eventual reply/commit time. Old offsets can skip reseeded IDs.
      if (age >= updateRetentionMs || age < 0) cursor = undefined;
    }
    if (signal.aborted) return;

    let updates: readonly T[];
    try {
      updates = await fetchUpdates(cursor?.offset, signal);
    } catch (error) {
      await retry(error);
      continue;
    }
    if (signal.aborted) return;
    if (updates.length === 0) {
      cursor = undefined;
      continue;
    }

    // Even if the caller missed a malformed ID, never admit or calculate an unsafe offset.
    const offset = nextOffset(updates);
    while (!signal.aborted) {
      try {
        await admitBatch(updates);
        cursor = { offset, requestedAt };
        break;
      } catch (error) {
        await retry(error);
      }
    }
  }
}
