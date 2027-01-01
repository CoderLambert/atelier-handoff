/**
 * @file 验证 Codex 工具摘要、输出和文件补丁的投影。
 * @implementation 直接输入原生通知，核对去重、增量回退、预算、状态与 MCP 字段白名单。
 * @updated 2027-01-01T20:20:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createOperations } from '#server/modules/runs/engines/codex/operations.js';
import type { EngineEvent } from '#shared/sessions/interop/index.js';

function setup() {
  const events: EngineEvent['payload'][] = [];
  const receive = createOperations((p) => events.push(p), new Map());
  function item(
    method: 'started' | 'completed',
    type: string,
    fields: Record<string, unknown> = {},
  ) {
    receive('item/' + method, { item: { id: 'I', type, ...fields } });
  }
  function result() {
    const p = events.at(-1);
    assert.ok(p?.type === 'operation.finished');
    return p;
  }
  return { events, receive, item, result };
}

test('native shell accepts one matching completion and prefers final output over deltas', () => {
  const { events, receive, item, result } = setup();
  const command = 'commandExecution';
  item('completed', command, { status: 'completed' });
  item('started', command, { command: 'printf demo' });
  item('started', command, { command: 'other' });
  receive('item/commandExecution/outputDelta', { itemId: 'I', delta: 'stale' });
  item('completed', 'fileChange', { status: 'completed' });
  item('completed', command, {
    status: 'completed',
    exitCode: 3,
    aggregatedOutput: '\x1b[31mdemo\x1b[0m',
  });
  item('completed', command, { status: 'completed' });
  item('started', command);
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], {
    type: 'operation.started',
    itemId: 'I',
    name: command,
    summary: 'printf demo',
  });
  assert.equal(result().output, 'demo\nexit code 3');
  assert.equal(result().status, 'failed');
});
test('shell delta fallback is bounded, redacts across frames and preserves exit code', () => {
  const { receive, item, result } = setup();
  item('started', 'commandExecution');
  for (const delta of ['sk-sensi', 'tive1234 ', 'x'.repeat(130000)])
    receive('item/commandExecution/outputDelta', { itemId: 'I', delta });
  item('completed', 'commandExecution', { status: 'completed', exitCode: 0 });
  const output = result().output;
  assert.ok(output && output.length <= 128000);
  assert.doesNotMatch(output, /sensitive/);
  assert.match(output, /…\nexit code 0$/);
});
test('updated diffs include all filenames, including moves and /dev/null', () => {
  const { events, receive, item, result } = setup();
  const changes = [
    { path: 'a', kind: { type: 'add' }, diff: 'first\n' },
    { path: 'b', kind: { type: 'update', move_path: 'c' }, diff: '@@ -1 +1 @@\n-old\n+new\n' },
    { path: 'd', kind: { type: 'delete' }, diff: 'last\n' },
  ];
  item('started', 'fileChange', { changes: changes.map(({ path, kind }) => ({ path, kind })) });
  receive('item/fileChange/patchUpdated', { itemId: 'I', changes });
  item('completed', 'fileChange', { status: 'completed' });
  assert.deepEqual(events[0], {
    type: 'operation.started',
    itemId: 'I',
    name: 'fileChange',
    summary: 'a\nb → c\nd',
  });
  assert.match(
    result().output ?? '',
    /^--- \/dev\/null\n\+\+\+ a\n.*\+first\n--- b\n\+\+\+ c\n.*\+new\n--- d\n\+\+\+ \/dev\/null\n.*-last\n$/s,
  );
});
test('cumulative diff budget never silently drops the remaining files', () => {
  const { item, result } = setup();
  const changes = ['a', 'b', 'c'].map((path) => ({
    path,
    kind: { type: 'update' },
    diff: 'x'.repeat(65000),
  }));
  item('started', 'fileChange', { changes });
  item('completed', 'fileChange', { status: 'completed' });
  const output = result().output;
  assert.ok(output && output.length <= 128000 && output.endsWith('…'));
});
test('MCP exposes text only, omitting arguments, metadata and non-text resources', () => {
  const { events, item, result } = setup();
  item('started', 'mcpToolCall', { server: 'atelier', tool: 'read', arguments: { hidden: true } });
  item('completed', 'mcpToolCall', {
    status: 'completed',
    result: {
      content: [
        { type: 'text', text: 'shown' },
        { type: 'image', data: 'hidden' },
      ],
      _meta: { hidden: true },
    },
  });
  assert.deepEqual(events[0], {
    type: 'operation.started',
    itemId: 'I',
    name: 'mcpToolCall',
    summary: 'atelier · read',
  });
  assert.equal(result().output, 'shown');
});
for (const type of ['commandExecution', 'fileChange', 'mcpToolCall'])
  test(type + ' never infers success from absent status', () => {
    const { events, item, result } = setup();
    item('started', type);
    item('completed', type);
    assert.equal(result().status, 'failed');
    assert.deepEqual(events[0], {
      type: 'operation.started',
      itemId: 'I',
      name: type,
      ...(type !== 'mcpToolCall' && { summary: '' }),
    });
  });
