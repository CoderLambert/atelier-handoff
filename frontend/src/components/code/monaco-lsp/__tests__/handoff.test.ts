/**
 * @file 测试编辑器诊断快照的身份和选择边界。
 * @implementation 校验模型被替换或版本变化、非 LSP 来源及重复打开时的目标固定。
 * @updated 2027-01-01T03:18:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { isCurrentModel, markerOrigin, markerKey } from '../handoff/selection';

test('version and model identity survive focus changes but not edits or reopen', () => {
  const expected = { modelId: 'one', documentVersion: 2 };
  const model = { id: 'one', getVersionId: () => 2, isDisposed: () => false };
  assert.ok(isCurrentModel(model, expected));
  assert.ok(!isCurrentModel({ ...model, id: 'two' }, expected));
  assert.ok(!isCurrentModel({ ...model, getVersionId: () => 3 }, expected));
  assert.ok(!isCurrentModel({ ...model, isDisposed: () => true }, expected));
});
test('non-LSP markers remain distinct even with duplicate messages', () => {
  assert.equal(markerOrigin('atelier-lsp:typescript'), 'lsp');
  assert.equal(markerOrigin('atelier-lsp'), 'lsp');
  assert.equal(markerOrigin('plugin'), 'marker');
  const common = {
    path: 'file.ts',
    line: 3,
    column: 7,
    endLine: 4,
    endColumn: 1,
    severity: 'error' as const,
    message: 'same',
  };
  assert.notEqual(markerKey({ ...common, source: 'A' }), markerKey({ ...common, source: 'B' }));
  assert.notEqual(markerKey(common), markerKey({ ...common, endColumn: 2 }));
});
