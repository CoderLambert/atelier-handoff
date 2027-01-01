/**
 * @file 将加载的会话窗口投影为可独立测量的行。
 * @implementation 按实体身份保留虚拟 key，分割大运行和只读批次并索引提问定位。
 * @updated 2027-01-01T12:00:00+08:00
 */
import type { Snapshot } from '@/api/types';
import { orderedTranscriptRows } from './ordered-model';
import type { OrderedRunWindow } from './ordered-run';
import type { LegacyTurn, OrderedTurn } from './turns';

type InheritedMessage = NonNullable<Snapshot['inheritedMessages']>[number];

type VirtualTranscriptRow =
  | { kind: 'inherited-head' | 'inherited-tail'; key: string; estimate: number }
  | { kind: 'inherited-message'; key: string; estimate: number; message: InheritedMessage }
  | { kind: 'legacy'; key: string; estimate: number; turn: LegacyTurn }
  | {
      kind: 'ordered';
      key: string;
      estimate: number;
      turn: OrderedTurn;
      window?: OrderedRunWindow;
      firstInTurn: boolean;
    };

const maxReadBatchSize = 12;

export function buildVirtualTranscriptRows(
  turns: readonly (OrderedTurn | LegacyTurn)[],
  inheritedMessages: Snapshot['inheritedMessages'],
) {
  const rows: VirtualTranscriptRow[] = [];
  const messages = new Map<string, number>();
  if (inheritedMessages?.length) {
    rows.push({ kind: 'inherited-head', key: 'inherited-head', estimate: 64 });
    for (const message of inheritedMessages) {
      messages.set(message.id, rows.length);
      rows.push({
        kind: 'inherited-message',
        key: `inherited:${message.id}`,
        estimate: 104,
        message,
      });
    }
    rows.push({ kind: 'inherited-tail', key: 'inherited-tail', estimate: 24 });
  }
  for (const turn of turns) {
    if (turn.kind === 'legacy') {
      if (turn.isRealMessage) messages.set(turn.message.id, rows.length);
      rows.push({ kind: 'legacy', key: `message:${turn.message.id}`, estimate: 115, turn });
      continue;
    }
    const { run, messages: runMessages, tools, permissions } = turn.slice;
    const prefix = `ordered:${run.id}`;
    if (run.purpose === 'compact') {
      rows.push({ kind: 'ordered', key: prefix, estimate: 58, turn, firstInTurn: true });
      continue;
    }
    const ordered = orderedTranscriptRows(run, runMessages, tools, permissions, maxReadBatchSize);
    const lastContentOrder = ordered.findLast(
      (row) => row.kind === 'user' || row.kind === 'text',
    )?.order;
    const firstUserKey = ordered.find((row) => row.kind === 'user')?.key;
    const lastRowKey = ordered.at(-1)?.key;
    let firstInTurn = true;
    if (run.scheduleMeta) {
      rows.push({
        kind: 'ordered',
        key: `${prefix}:head`,
        estimate: 56,
        turn,
        window: { kind: 'head' },
        firstInTurn,
      });
      firstInTurn = false;
    }
    const indexedText = new Set<string>();
    for (const row of ordered) {
      if (row.kind === 'user' || (row.kind === 'thinking' && !messages.has(row.message.id))) {
        messages.set(row.message.id, rows.length);
      }
      if (row.kind === 'text' && !indexedText.has(row.message.id)) {
        indexedText.add(row.message.id);
        messages.set(row.message.id, rows.length);
      }
      rows.push({
        kind: 'ordered',
        key: `${prefix}:row:${row.key}`,
        estimate: row.kind === 'user' || row.kind === 'text' ? 115 : 36,
        turn,
        firstInTurn,
        window: { kind: 'row', row, lastContentOrder, firstUserKey, lastRowKey },
      });
      firstInTurn = false;
    }
    rows.push({
      kind: 'ordered',
      key: `${prefix}:tail`,
      estimate: 52,
      turn,
      firstInTurn,
      window: { kind: 'tail' },
    });
  }
  return { rows, messages };
}
