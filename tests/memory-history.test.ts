/**
 * @file 核对按需回忆的来源复查、项目归属、隐私和历史副本处理。
 * @implementation 使用临时 SQLite 及真实 Store 改变引用、运行状态和消息，验证检索内容以及再次打开的条件。
 * @updated 2027-01-01T02:24:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { Store } from '#server/store.js';
import { createHistoryRecall } from '#server/modules/memory/history/service.js';
import { emptyDraft, now, type Message, type Run } from '#shared/types.js';
import type { HistoryHit } from '#shared/memory/history.js';
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-history-'));
  const store = new Store(root);
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  const service = createHistoryRecall(store);
  const at = now();
  for (const id of ['p', 'q'])
    store.put('projects', {
      id,
      name: id,
      path: join(root, id),
      available: true,
      createdAt: at,
      branch: '',
    });
  function add(sessionId: string, projectId = 'p', changes: Partial<Run> = {}) {
    store.put('sessions', {
      id: sessionId,
      projectId,
      title: sessionId,
      draft: emptyDraft(),
      sdkSessionId: null,
      createdAt: at,
      updatedAt: at,
      status: 'active',
    });
    store.projectSessionRefs.attach(projectId, sessionId, at);
    const run = store.put('runs', {
      id: 'run-' + sessionId,
      sessionId,
      projectId,
      prompt: 'original',
      status: 'completed',
      mode: 'edit',
      startedAt: at,
      endedAt: at,
      createdAt: at,
      error: null,
      reason: null,
      retryOf: null,
      plan: [],
      usage: null,
      contextPaths: [],
      attachmentIds: [],
      config: store.config(),
      ...changes,
    });
    let i = 0;
    return (text: string, role: Message['role'] = 'user') =>
      store.put('messages', {
        id: sessionId + '-' + i++,
        runId: run.id,
        sessionId,
        text,
        role,
        createdAt: at,
      });
  }
  const search = (query = 'SQLite', project = 'p') =>
    service.search(project, { confirmed: true, query });
  const source = ({ fingerprint, messageId, sessionId, runId }: HistoryHit, project = 'p') =>
    service.verify(project, { confirmed: true, fingerprint, messageId, sessionId, runId });
  return { store, at, add, search, source, service };
}
const decision = '我们最终决定采用 SQLite，因为它支持本地事务。';
test('real source, related context, changed text, missing message and forged scope', (t) => {
  const f = fixture(t);
  const put = f.add('primary');
  const m = put(decision);
  put('这是离线存储的依据。', 'assistant');
  f.add('private', 'q')('Private SQLite');
  const result = f.search('我们之前为什么选择 SQLite？');
  assert.equal(result.hits.length, 1);
  const hit = result.hits[0];
  assert.ok(hit);
  assert.equal(hit.kind, 'decision');
  assert.equal(hit.messageId, m.id);
  assert.equal(hit.excerpt, decision);
  assert.equal(hit.context[0]?.excerpt, '这是离线存储的依据。');
  assert.deepEqual(f.source(hit), { valid: true });
  assert.throws(() => f.source(hit, 'q'));
  assert.throws(() => f.source({ ...hit, runId: 'other' }));
  assert.throws(() => f.source({ ...hit, fingerprint: '0'.repeat(64) }));
  f.store.update('messages', m.id, { text: 'revised' });
  assert.throws(() => f.source(hit));
  assert.deepEqual(f.search().hits, []);
  f.store.put('messages', m);
  f.store.delete('messages', m.id);
  assert.deepEqual(f.search().hits, []);
  assert.throws(() => f.source(hit));
});
test('scope revocation and session controls invalidate a result and block a second search', (t) => {
  const f = fixture(t);
  f.add('s')(decision);
  const hit = f.search().hits[0];
  assert.ok(hit);
  const excluded = () => {
    assert.throws(() => f.source(hit));
    assert.deepEqual(f.search().hits, []);
  };
  f.store.projectSessionRefs.attach('q', 's', f.at);
  excluded();
  f.store.projectSessionRefs.detach('q', 's');
  f.store.update('sessions', 's', { memoryDisabled: true });
  excluded();
  f.store.update('sessions', 's', { memoryDisabled: undefined, status: 'archived' });
  excluded();
  f.store.update('sessions', 's', { status: 'active' });
  f.store.projectSessionRefs.detach('p', 's');
  excluded();
  f.store.projectSessionRefs.attach('p', 's', f.at);
  assert.deepEqual(f.source(hit), { valid: true });
  f.store.update('projects', 'p', { available: false });
  assert.throws(() => f.search());
  assert.throws(() => f.source(hit));
});
test('no secrets or disabled, derived and wrong-scope messages in excerpts, context or titles', (t) => {
  const f = fixture(t);
  const put = f.add('good');
  put('SQLite password: secret-sample');
  put(decision);
  put('Authorization: Bearer test-token-value', 'assistant');
  f.store.update('sessions', 'good', { title: 'password: sensitive-title' });
  f.add('paused', 'p', { memoryDisabled: true })('paused SQLite');
  f.add('compact', 'p', { purpose: 'compact' })('compact SQLite');
  f.add('cross', 'p', { runScope: { kind: 'workspace', projectId: 'q' } })('wrong SQLite');
  f.add('retry', 'p', { retryOf: 'run-good' })('retry SQLite');
  f.add('scheduled')('scheduled SQLite');
  f.store.update('sessions', 'scheduled', { origin: 'schedule' });
  const view = f.search();
  assert.equal(view.hits.length, 1);
  assert.deepEqual(view.hits[0]?.context, []);
  assert.doesNotMatch(
    JSON.stringify(view),
    /password|secret-sample|sensitive-title|Bearer|test-token|wrong|retry|paused|scheduled/u,
  );
  assert.throws(() => f.search('token: fake-value'));
});
test('original messages remain searchable once through compaction, restart copies and forks', (t) => {
  const f = fixture(t);
  const original = f.add('a')(decision);
  f.add('b')(decision);
  const next = f.add('derived');
  f.store.update('sessions', 'derived', {
    fork: { sourceSessionId: 'a', sourceMessageId: original.id, sourceTitle: 'a' },
    inheritedMessages: [{ ...original, text: 'SQLite inherited-only' }],
  });
  next('产品设计要求：保留键盘导航。');
  assert.equal(f.search().hits.length, 1);
  assert.equal(f.search('inherited-only').hits.length, 0);
  assert.equal(f.search('我之前提出过哪些产品设计要求？').hits[0]?.kind, 'requirement');
});
