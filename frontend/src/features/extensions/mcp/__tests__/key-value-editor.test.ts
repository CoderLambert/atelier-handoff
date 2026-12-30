/**
 * @file 验证 MCP 键值对编辑器的 envNames 预填与回退序列化逻辑。
 * @implementation 确保声明的 envNames 自动预填到内联行，留空时回退本机环境而填入值时正常保存。
 * @updated 2026-12-09T01:49:00-06:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialStdioEnvRows, keyValueRowsToRecord } from '../key-value-editor';

test('initialStdioEnvRows merges existing inline env with missing declared envNames', () => {
  const rows = initialStdioEnvRows({ EXISTING_KEY: 'saved-value' }, [
    'EXISTING_KEY',
    'CONTEXT7_API_KEY',
  ]);

  assert.deepEqual(
    rows.map(({ key, value }) => ({ key, value })),
    [
      { key: 'EXISTING_KEY', value: 'saved-value' },
      { key: 'CONTEXT7_API_KEY', value: '' },
    ],
  );
});

test('keyValueRowsToRecord omits empty prefilled envNames rows while preserving filled values', () => {
  const rows = initialStdioEnvRows(undefined, ['CONTEXT7_API_KEY', 'EXTRA_KEY']);
  rows[0]!.value = 'ctx7-live-key';

  const record = keyValueRowsToRecord(rows, {
    fallbackEnvNames: new Set(['CONTEXT7_API_KEY', 'EXTRA_KEY']),
  });

  assert.deepEqual(record, { CONTEXT7_API_KEY: 'ctx7-live-key' });
});
