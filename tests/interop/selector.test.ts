/**
 * @file 核对会话引擎的选择、能力展示和委派边界。
 * @implementation 用 IA13 HTTP 样本验证会话归属、模型失效和外部引擎权限收窄。
 * @updated 2027-01-01T09:44:43+08:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { interopEnginesSchema } from '#shared/sessions/interop/http.js';
import {
  externalDraftAllowed,
  inspectActive,
  visibleTools,
} from '../../frontend/src/features/chat/interop/selection.js';

const sample = JSON.parse(readFileSync('scripts/linux/interop/http.json', 'utf8'));
const inspect = interopEnginesSchema.parse(sample.inspect);
const codex = inspectActive(inspect, 'p', 's', 'codex');
const draft: import('#shared/sessions/types.js').Draft = {
  text: 'test',
  mode: 'readonly',
  executionPreference: 'project-v1',
  contextPaths: [],
  attachmentIds: [],
  model: 'gpt-5.4',
};

test('inspect requires the exact project, session and engine, never a fallback', () => {
  assert.equal(codex?.engine, 'codex');
  assert.equal(inspectActive(inspect, 'other', 's', 'codex'), undefined);
  assert.equal(inspectActive(inspect, 'p', 'other', 'codex'), undefined);
  assert.equal(inspectActive(inspect, 'p', 's', 'claude'), undefined);
  assert.equal(inspectActive({ ...inspect, target: undefined }, 'p', 's', 'codex'), undefined);
});

test('native read-only and Atelier approval remain separate, stale models cannot submit', () => {
  assert.ok(codex);
  assert.equal(visibleTools(codex, 'readonly').includes('terminal_input'), false);
  assert.equal(visibleTools(codex, 'edit').includes('terminal_input'), true);
  assert.deepEqual(visibleTools({ ...codex, available: false }, 'edit'), []);
  assert.equal(externalDraftAllowed(codex, draft), true);
  assert.equal(externalDraftAllowed(codex, { ...draft, mode: 'edit' }), true);
  assert.equal(
    externalDraftAllowed({ ...codex, engine: 'acp' }, { ...draft, mode: 'edit' }),
    false,
  );
  assert.equal(externalDraftAllowed({ ...codex, available: false }, draft), false);
  assert.equal(externalDraftAllowed(codex, { ...draft, model: 'claude-sonnet-4-5' }), false);
  assert.equal(externalDraftAllowed(codex, { ...draft, executionPreference: 'native-v1' }), false);
  assert.equal(externalDraftAllowed(codex, { ...draft, approvalMode: 'automatic' }), false);
  assert.equal(externalDraftAllowed(codex, { ...draft, attachmentIds: ['file'] }), false);
  assert.equal(
    externalDraftAllowed(codex, { ...draft, extensionSelections: [{ id: 'skill', version: 1 }] }),
    false,
  );
});
