/**
 * @file 校验 Codex 持续模式的草稿与消息生命周期。
 * @implementation 覆盖本地重载、服务端控制同步、历史前缀、消息入队和失败保留。来源标记禁止进入消息。
 * @updated 2027-01-01T20:13:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptyDraft,
  readDraft,
  storage,
  submitDraft,
  updateDraft,
  deleteDraft,
  syncServerDraftControls,
} from '../drafts';
import type { SessionMessageBody } from '@/use-query/sessions/use-send-session-message';
import { storageKeyForDraft } from '../storage-keys';

test('Codex persists mode across reload and queued turns, never forwards branch origin and preserves retry text', async (t) => {
  const id = 'codex-mode-queue';
  const saved = new Map<string, string>();
  t.mock.method(storage, 'get', (key: string) => saved.get(key) ?? null);
  t.mock.method(storage, 'set', (key: string, value: string) => saved.set(key, value));
  t.mock.method(storage, 'remove', (key: string) => saved.delete(key));
  const base = {
    ...emptyDraft('readonly'),
    model: 'test',
    codexOrigin: { sessionId: 'source', side: true },
  };
  const requests: SessionMessageBody[] = [];
  let fail = true;
  const submit = () =>
    submitDraft(
      id,
      base,
      async ({ body }) => {
        requests.push(body);
        if (fail) throw new Error('try again');
        return { queuedMessage: { id: 'q', text: body.text, createdAt: 'now', error: null } };
      },
      false,
      undefined,
      false,
      undefined,
      undefined,
      false,
      true,
    );
  try {
    saved.set(storageKeyForDraft(id), JSON.stringify({ ...base, codexMode: 'plan' }));
    assert.equal(readDraft(id, base).codexMode, 'plan');
    assert.equal(syncServerDraftControls(id, { ...base, codexMode: 'default' }), true);
    assert.equal(readDraft(id, base).codexMode, 'default');
    updateDraft(id, { ...base, text: '/plan verify' });
    await assert.rejects(submit(), /try again/);
    assert.equal(readDraft(id).text, '/plan verify');
    fail = false;
    await submit();
    assert.deepEqual(requests[0], requests[1]);
    assert.equal(requests[1]?.text, '/plan verify');
    assert.equal(requests[1]?.codexMode, 'plan');
    assert.ok(!Object.hasOwn(requests[1] ?? {}, 'codexOrigin'));
    assert.equal(readDraft(id).codexMode, 'plan');
    updateDraft(id, (draft) => ({ ...draft, text: 'follow-up' }));
    await submit();
    assert.equal(requests[2]?.codexMode, 'plan');
    updateDraft(id, (draft) => ({ ...draft, text: '/default do it' }));
    await submit();
    assert.equal(requests[3]?.codexMode, 'default');
    assert.equal(readDraft(id).codexMode, 'default');
  } finally {
    await deleteDraft(id, async () => {});
  }
});
