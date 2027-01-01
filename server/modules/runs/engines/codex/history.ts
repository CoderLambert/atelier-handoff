/**
 * @file Codex 恢复线程与分叉前的分页历史核验。
 * @implementation 对分页游标与数量设限，拒绝包含活动轮次的线程。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { z } from 'zod';
import { cursor, turn, type Transport } from './types.js';
const page = z.object({ data: z.array(turn).max(100), nextCursor: cursor });
async function* historyPages(transport: Transport, threadId: string, first?: string | null) {
  const cursors = new Set<string>();
  let next = first;
  do {
    if (next) {
      if (cursors.has(next) || cursors.size >= 100) throw new Error('pagination_limit');
      cursors.add(next);
    }
    const result = await transport.request(
      'thread/turns/list',
      { threadId, cursor: next, sortDirection: 'desc', limit: 100, itemsView: 'notLoaded' },
      page,
    );
    yield result.data;
    next = result.nextCursor;
  } while (next);
}

export async function history(transport: Transport, threadId: string, first?: string | null) {
  const turns: z.infer<typeof turn>[] = [];
  for await (const entries of historyPages(transport, threadId, first)) {
    if (entries.some((entry) => entry.status === 'inProgress')) throw new Error('active_turn');
    turns.push(...entries);
  }
  return turns;
}

export async function lastCompletedTurn(transport: Transport, threadId: string) {
  for await (const turns of historyPages(transport, threadId)) {
    const latest = turns.find((entry) => entry.status === 'completed');
    if (latest) return latest.id;
  }
}
