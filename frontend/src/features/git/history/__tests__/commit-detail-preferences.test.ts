/**
 * @file 验证提交详情阅读模式持久化与已审进度辅助函数。
 * @implementation 覆盖默认单文件模式、localStorage 读写、非法值与存储异常降级，以及按 commitOid 隔离的已审集合切换逻辑。
 * @updated 2026-12-29T02:29:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COMMIT_DETAIL_IGNORE_WHITESPACE_KEY,
  COMMIT_DETAIL_READING_MODE_KEY,
  readCommitDetailIgnoreWhitespace,
  readCommitDetailReadingMode,
  toggleCommitFileViewed,
  writeCommitDetailIgnoreWhitespace,
  writeCommitDetailReadingMode,
  type StorageLike,
} from '../commit-detail-preferences';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

test('defaults to single reading mode when storage is absent or empty', () => {
  assert.equal(readCommitDetailReadingMode(null), 'single');
  assert.equal(readCommitDetailReadingMode(createMemoryStorage()), 'single');
});

test('reads and writes valid reading mode values', () => {
  const storage = createMemoryStorage();
  writeCommitDetailReadingMode('stream', storage);
  assert.equal(storage.getItem(COMMIT_DETAIL_READING_MODE_KEY), 'stream');
  assert.equal(readCommitDetailReadingMode(storage), 'stream');

  writeCommitDetailReadingMode('single', storage);
  assert.equal(readCommitDetailReadingMode(storage), 'single');
});

test('falls back safely on invalid values or throwing storage', () => {
  assert.equal(
    readCommitDetailReadingMode(createMemoryStorage({ [COMMIT_DETAIL_READING_MODE_KEY]: 'grid' })),
    'single',
  );
  const throwingStorage: StorageLike = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.equal(readCommitDetailReadingMode(throwingStorage), 'single');
  assert.doesNotThrow(() => writeCommitDetailReadingMode('stream', throwingStorage));
});

test('toggleCommitFileViewed isolates viewed sets by commitOid and toggles keys cleanly', () => {
  const initial = { oid: 'aaa111', viewed: new Set<string>(['0:a.ts']) };
  const added = toggleCommitFileViewed(initial, 'aaa111', '1:b.ts');
  assert.equal(added.oid, 'aaa111');
  assert.deepEqual([...added.viewed].sort(), ['0:a.ts', '1:b.ts']);

  const removed = toggleCommitFileViewed(added, 'aaa111', '0:a.ts');
  assert.deepEqual([...removed.viewed], ['1:b.ts']);

  // Switching commits resets viewed state cleanly
  const nextCommit = toggleCommitFileViewed(removed, 'bbb222', '0:c.ts');
  assert.equal(nextCommit.oid, 'bbb222');
  assert.deepEqual([...nextCommit.viewed], ['0:c.ts']);
});

test('reads, writes, and safely falls back for ignoreWhitespace preference', () => {
  assert.equal(readCommitDetailIgnoreWhitespace(null), false);
  const storage = createMemoryStorage();
  assert.equal(readCommitDetailIgnoreWhitespace(storage), false);

  writeCommitDetailIgnoreWhitespace(true, storage);
  assert.equal(storage.getItem(COMMIT_DETAIL_IGNORE_WHITESPACE_KEY), 'true');
  assert.equal(readCommitDetailIgnoreWhitespace(storage), true);

  writeCommitDetailIgnoreWhitespace(false, storage);
  assert.equal(storage.getItem(COMMIT_DETAIL_IGNORE_WHITESPACE_KEY), 'false');
  assert.equal(readCommitDetailIgnoreWhitespace(storage), false);

  assert.equal(
    readCommitDetailIgnoreWhitespace(
      createMemoryStorage({ [COMMIT_DETAIL_IGNORE_WHITESPACE_KEY]: 'invalid' }),
    ),
    false,
  );
  const throwingStorage: StorageLike = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.equal(readCommitDetailIgnoreWhitespace(throwingStorage), false);
  assert.doesNotThrow(() => writeCommitDetailIgnoreWhitespace(true, throwingStorage));
});
