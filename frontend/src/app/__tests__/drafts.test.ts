/**
 * @file 测试 drafts.ts 的单调递增 revision 写入收敛逻辑。
 * @implementation 验证提交引用保留草稿与附件、限制重复或超限引用，核对旧 revision 的异步写入与服务端控制同步不会覆盖新草稿，以及 discard 后 revision 继续单调递增。
 * @updated 2027-01-01T00:54:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendCommitQuote,
  applyDraftIfRevisionCurrent,
  discardDraft,
  emptyDraft,
  getDraftRevision,
  readDraft,
  syncServerDraftControls,
  updateDraft,
} from '../drafts';
import { storageKeyForDraft } from '../storage-keys';

function installMemoryLocalStorage() {
  const backing = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return backing.size;
    },
    clear() {
      backing.clear();
    },
    getItem(key: string) {
      return backing.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(backing.keys())[index] ?? null;
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    setItem(key: string, value: string) {
      backing.set(key, value);
    },
  };
  const previous = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return {
    backing,
    restore() {
      Object.defineProperty(globalThis, 'localStorage', {
        value: previous,
        configurable: true,
        writable: true,
      });
    },
  };
}

test('older draft revision cannot overwrite newer draft in store or localStorage', () => {
  const env = installMemoryLocalStorage();
  const id = 'new:draft-revision-race-1';
  try {
    const rev1 = updateDraft(id, { ...emptyDraft('edit'), text: 'first version' });
    const rev2 = updateDraft(id, { ...emptyDraft('edit'), text: 'second version' });
    assert.ok(rev2 > rev1, 'revision must increase monotonically');
    assert.equal(getDraftRevision(id), rev2);

    const appliedStale = applyDraftIfRevisionCurrent(id, rev1, {
      ...emptyDraft('edit'),
      text: 'stale overwrite attempt',
    });
    assert.equal(appliedStale, false);
    assert.equal(readDraft(id).text, 'second version');

    const persistedRaw = env.backing.get(storageKeyForDraft(id));
    assert.ok(persistedRaw);
    assert.equal((JSON.parse(persistedRaw) as { text: string }).text, 'second version');

    const appliedCurrent = applyDraftIfRevisionCurrent(id, rev2, {
      ...emptyDraft('edit'),
      text: 'third version',
    });
    assert.equal(appliedCurrent, true);
    assert.equal(readDraft(id).text, 'third version');
    assert.ok(getDraftRevision(id) > rev2);
  } finally {
    discardDraft(id);
    env.restore();
  }
});

test('syncServerDraftControls rejects stale baseRevision and preserves newer local controls', () => {
  const env = installMemoryLocalStorage();
  const id = 'session-revision-sync-2';
  try {
    const rev1 = updateDraft(id, {
      ...emptyDraft('edit'),
      text: 'working note',
      model: 'claude-sonnet',
    });
    // Simulate discarding pending timer while keeping revision counter monotonic
    discardDraft(id);
    const revAfterDiscard = getDraftRevision(id);
    assert.ok(revAfterDiscard > rev1, 'discardDraft must advance monotonic revision');

    const applied = syncServerDraftControls(
      id,
      { ...emptyDraft('readonly'), model: 'stale-model' },
      rev1,
    );
    assert.equal(applied, false);
  } finally {
    discardDraft(id);
    env.restore();
  }
});

test('commit quotes preserve pending edits and attachments, reject duplicates and limits without writing', () => {
  const env = installMemoryLocalStorage();
  const id = 'new:commit-quote-1';
  const oid = 'a'.repeat(40);
  const server = emptyDraft('edit');
  try {
    const edited = {
      ...server,
      text: 'before',
      contextPaths: ['src/a.ts'],
      attachmentIds: ['asset'],
    };
    updateDraft(id, edited);
    assert.equal(appendCommitQuote(id, server, oid, 'selected'), 'added');
    const expected = { ...edited, messageQuotes: [{ id: 'git-commit:' + oid, text: 'selected' }] };
    assert.deepEqual(readDraft(id, server), expected);
    const revision = getDraftRevision(id);
    assert.equal(appendCommitQuote(id, server, oid, 'different locale'), 'duplicate');
    assert.equal(appendCommitQuote(id, server, 'b'.repeat(40), 'x'.repeat(32000)), 'tooLong');
    assert.equal(getDraftRevision(id), revision);
    assert.deepEqual(readDraft(id, server), expected);
    const full = {
      ...edited,
      messageQuotes: Array.from({ length: 5 }, (_, i) => ({ id: String(i), text: 'other' })),
    };
    updateDraft(id, full);
    assert.equal(appendCommitQuote(id, server, oid, 'selected'), 'limit');
    assert.deepEqual(readDraft(id, server), full);
  } finally {
    discardDraft(id);
    env.restore();
  }
});
