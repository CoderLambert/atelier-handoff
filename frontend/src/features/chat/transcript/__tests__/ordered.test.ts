/**
 * @file 验证权威对话顺序模型的原生到达排序与相邻只读折叠。
 * @implementation 覆盖正文顺序、相邻工具分组、虚拟行尺寸上限和跨页稳定身份。
 * @updated 2027-01-01T13:39:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Run, Message, ToolCall } from '@shared/types';
import { orderedTranscriptRows } from '../ordered-model';

const at = new Date().toISOString();
const run: Run = {
  id: 'run',
  sessionId: 'session',
  projectId: 'project',
  prompt: 'begin',
  status: 'running',
  mode: 'readonly',
  createdAt: at,
  startedAt: at,
  endedAt: null,
  reason: null,
  error: null,
  retryOf: null,
  contextPaths: [],
  attachmentIds: [],
  plan: [],
  usage: null,
  config: { gateway: 'http://fixture.test', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  transcript: {
    version: 1,
    notices: [{ kind: 'api_retry', order: 6, at, attempt: 1, maxRetries: 3 }],
  },
};
const messages: Message[] = [
  {
    id: 'user',
    sessionId: 'session',
    runId: 'run',
    role: 'user',
    text: 'begin',
    createdAt: at,
    transcriptOrder: 1,
  },
  {
    id: 'assistant',
    sessionId: 'session',
    runId: 'run',
    role: 'assistant',
    text: 'First 🧭\n\nSecond\n\nLast',
    createdAt: at,
    forkAnchor: { sdkSessionId: 'sdk', messageId: 'anchor' },
    transcriptParts: [
      { id: 'first', order: 2, at, start: 0, end: 10 },
      { id: 'second', order: 4, at, start: 10, end: 18 },
      { id: 'last', order: 8, at, start: 18, end: 22 },
    ],
  },
  {
    id: 'insertion',
    sessionId: 'session',
    runId: 'run',
    role: 'user',
    text: 'inserted',
    createdAt: at,
    transcriptOrder: 7,
  },
];
const tool = (id: string, order: number): ToolCall => ({
  id,
  runId: 'run',
  sessionId: 'session',
  name: 'Bash',
  inputSummary: `echo ${id}`,
  status: 'running',
  output: '',
  startedAt: at,
  endedAt: null,
  transcriptOrder: order,
});
const tools = [tool('slow', 3), tool('fast', 5)];
test('transcript keeps native arrival order through reverse tool completion and UTF-16 slices', () => {
  const completed = tools.map((item, index) => ({
    ...item,
    status: 'succeeded' as const,
    endedAt: new Date(Date.parse(at) + (index ? 100 : 200)).toISOString(),
  }));
  const rows = orderedTranscriptRows(run, messages, completed);
  assert.deepEqual(
    rows.map((row) => [row.kind, row.order]),
    [
      ['user', 1],
      ['text', 2],
      ['tool', 3],
      ['text', 4],
      ['tool', 5],
      ['user', 7],
      ['text', 8],
    ],
  );
  const text = rows.flatMap((row) => (row.kind === 'text' ? [row] : []));
  assert.equal(text.map((row) => row.text).join(''), messages[1]?.text);
  assert.deepEqual(
    text.map((row) => row.footer),
    [false, false, true],
  );
  assert.ok(text.every((row) => row.message === messages[1]));
});

test('projects thinking parts in order and attaches footer only to the last text part', () => {
  const run = {
    id: 'run-thinking',
    sessionId: 'sess-1',
    status: 'completed',
    createdAt: '2026-12-01T19:00:00.000Z',
  } as Run;
  const message: Message = {
    id: 'msg-thinking',
    sessionId: 'sess-1',
    runId: 'run-thinking',
    role: 'assistant',
    text: 'Final answer',
    transcriptParts: [
      {
        id: 'msg-thinking:1',
        kind: 'thinking',
        order: 1,
        at: '2026-12-01T19:00:01.000Z',
        start: 0,
        end: 0,
        thinking: 'Step-by-step reasoning',
      },
      {
        id: 'msg-thinking:2',
        order: 2,
        at: '2026-12-01T19:00:02.000Z',
        start: 0,
        end: 'Final answer'.length,
      },
    ],
    createdAt: '2026-12-01T19:00:01.000Z',
  };
  const rows = orderedTranscriptRows(run, [message], []);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.kind, 'thinking');
  if (rows[0]?.kind === 'thinking') {
    assert.equal(rows[0].text, 'Step-by-step reasoning');
  }
  assert.equal(rows[1]?.kind, 'text');
  if (rows[1]?.kind === 'text') {
    assert.equal(rows[1].text, 'Final answer');
    assert.equal(rows[1].footer, true);
  }
});

test('only adjacent read calls are eligible to fold', () => {
  const read = tools.map((item) => ({ ...item, name: 'Read', status: 'succeeded' as const }));
  assert.equal(
    orderedTranscriptRows(run, messages, read).filter((row) => row.kind === 'tool').length,
    2,
  );
  const firstRead = read[0];
  const secondRead = read[1];
  assert.ok(firstRead && secondRead);
  const adjacent = [firstRead, { ...secondRead, transcriptOrder: 4 }];
  assert.equal(
    orderedTranscriptRows(run, [], adjacent).filter((row) => row.kind === 'tool').length,
    1,
  );
  assert.equal(
    orderedTranscriptRows(
      run,
      [],
      [tools[0], tools[1]].filter((item): item is ToolCall => Boolean(item)),
    ).filter((row) => row.kind === 'tool').length,
    2,
  );
});

test('breaks a single long read batch into bounded rows without changing tool identity', () => {
  const reads = Array.from({ length: 4000 }, (_, index) => ({
    ...tool(`read-${index}`, index + 10),
    name: 'Read',
    status: 'succeeded' as const,
  }));
  const ordered = orderedTranscriptRows(run, messages, reads, [], 12);
  const batches = ordered.flatMap((row) => (row.kind === 'tool' ? [row.tools] : []));
  assert.equal(batches.flat().length, reads.length);
  assert.ok(batches.every((batch) => batch.length >= 1 && batch.length <= 12));
  assert.deepEqual(batches.flat(), reads);
  const laterPage = orderedTranscriptRows(run, [], reads.slice(117), [], 12);
  const firstLoaded = laterPage[0];
  assert.ok(firstLoaded);
  assert.ok(ordered.some((row) => row.key === firstLoaded.key));
});
