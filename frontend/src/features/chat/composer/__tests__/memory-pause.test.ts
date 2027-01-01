/**
 * @file 验证输入区的本轮记忆停用和新会话选择。
 * @implementation 使用隔离的草稿存储与入队回执，检查重试、持久化、幂等键和迟到编辑。
 * @updated 2027-01-01T01:02:00+08:00
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import {
  discardDraft,
  emptyDraft,
  readDraft,
  storage,
  submitDraft,
  updateDraft,
} from '@/app/drafts';
import { actions, store } from '@/app/store';
import { sessionSchema } from '@/api/session-schemas';
import type { SendSessionMessageInput } from '@/use-query/sessions/use-send-session-message';

const draft = { ...emptyDraft(), text: 'Example task' };
const accepted = { queuedMessage: { id: 'q', text: draft.text, createdAt: '', error: null } };

function isolatedDrafts(t: TestContext, ...ids: string[]) {
  const local = new Map<string, string>();
  t.mock.method(storage, 'get', (key: string) => local.get(key) ?? null);
  t.mock.method(storage, 'set', (key: string, value: string) => local.set(key, value));
  t.mock.method(storage, 'remove', (key: string) => local.delete(key));
  t.after(() => {
    for (const id of ids) discardDraft(id);
  });
}

test('turn opt-out survives reload, retry and switching projects, then clears on queue receipt', async (t) => {
  const id = 'pause-a';
  isolatedDrafts(t, id, 'pause-b');
  updateDraft(id, { ...draft, memoryPause: 'turn' });
  store.dispatch(actions.dropDraft(id));
  assert.equal(readDraft(id).memoryPause, 'turn');
  assert.equal(readDraft('pause-b').memoryPause, undefined);
  const attempts: SendSessionMessageInput[] = [];
  const send = async (input: SendSessionMessageInput) => {
    attempts.push(input);
    if (attempts.length === 1) throw new Error('lost response');
    return accepted;
  };
  await assert.rejects(submitDraft(id, draft, send), /lost response/);
  assert.equal(readDraft(id).memoryPause, 'turn');
  await submitDraft(id, draft, send);
  assert.deepEqual(attempts[0], attempts[1]);
  assert.equal(attempts[0]?.body.memoryDisabled, true);
  assert.equal(attempts[0]?.disableSessionMemory, undefined);
  assert.equal(Object.hasOwn(attempts[0]?.body ?? {}, 'memoryPause'), false);
  assert.equal(readDraft(id).memoryPause, undefined);
  updateDraft(id, draft);
  await submitDraft(id, draft, send);
  assert.equal(attempts[2]?.body.memoryDisabled, undefined);
});

test('changing a failed send to no memory uses a new key and consumes only the accepted turn', async (t) => {
  const id = 'pause-pending';
  isolatedDrafts(t, id);
  updateDraft(id, draft);
  const attempts: SendSessionMessageInput[] = [];
  const send = async (input: SendSessionMessageInput) => {
    attempts.push(input);
    if (attempts.length === 1) throw new Error('offline');
    updateDraft(id, (current) => ({ ...current, text: 'New input' }));
    return accepted;
  };
  await assert.rejects(submitDraft(id, draft, send), /offline/);
  updateDraft(id, { ...draft, memoryPause: 'turn' });
  await submitDraft(id, draft, send);
  assert.notEqual(attempts[0]?.body.idempotencyKey, attempts[1]?.body.idempotencyKey);
  assert.equal(readDraft(id).text, 'New input');
  assert.equal(readDraft(id).memoryPause, undefined);
});

test('only a new session with an explicit session pause marks creation, both modes suppress the first turn', async (t) => {
  const ids = ['new:turn', 'new:session', 'new:normal'];
  isolatedDrafts(t, ...ids, 'turn', 'session', 'normal');
  for (const memoryPause of ['turn', 'session', undefined] as const) {
    const id = 'new:' + (memoryPause ?? 'normal');
    updateDraft(id, { ...draft, memoryPause });
    await submitDraft(id, draft, async ({ body, disableSessionMemory }) => {
      assert.equal(body.memoryDisabled, memoryPause ? true : undefined);
      assert.equal(disableSessionMemory, memoryPause === 'session' ? true : undefined);
      assert.equal(Object.hasOwn(body, 'memoryPause'), false);
      return accepted;
    });
  }
});

test('session response validates opt-out and supports old data', () => {
  const base = {
    id: 'x',
    projectId: 'p',
    title: '',
    status: 'active',
    sdkSessionId: null,
    createdAt: '',
    updatedAt: '',
    draft,
  };
  assert.equal(sessionSchema.parse(base).memoryDisabled, undefined);
  assert.equal(sessionSchema.parse({ ...base, memoryDisabled: true }).memoryDisabled, true);
  assert.equal(sessionSchema.safeParse({ ...base, memoryDisabled: 'false' }).success, false);
});
