/**
 * @file 回归测试工作台插件向输入框插入文件引用与文本的规范化行为。
 * @implementation 覆盖 contextPaths 转行内文件引用、反引号 `@path:L9` 剥离、多文件追加去重、代码块保护及 replace 模式。
 * @updated 2026-12-25T09:10:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyWorkbenchComposerInsert, normalizeInsertedComposerText } from '../composer-insert';

test('normalizeInsertedComposerText strips backticks from @path and @path:L9 references outside code fences', () => {
  const single = normalizeInsertedComposerText('`@prototype/index.html:L9`');
  assert.equal(single.text, '@prototype/index.html:L9');
  assert.deepEqual(single.references, [
    {
      kind: 'file',
      start: 0,
      end: '@prototype/index.html:L9'.length,
      text: '@prototype/index.html:L9',
    },
  ]);

  const withFence = normalizeInsertedComposerText(
    '`@src/app.ts:L11-L25`\n```ts\nconst x = "`@keep/me.ts`";\n```',
  );
  assert.equal(withFence.text, '@src/app.ts:L11-L25\n```ts\nconst x = "`@keep/me.ts`";\n```');
  assert.deepEqual(withFence.references, [
    {
      kind: 'file',
      start: 0,
      end: '@src/app.ts:L11-L25'.length,
      text: '@src/app.ts:L11-L25',
    },
  ]);
});

test('applyWorkbenchComposerInsert converts contextPaths into inline file reference tokens matching @ picker', () => {
  const first = applyWorkbenchComposerInsert(
    { text: '', composerReferences: undefined },
    { contextPaths: ['prototype/index.html'] },
    10_000,
  );
  assert.equal(first.changed, true);
  assert.equal(first.text, '@prototype/index.html ');
  assert.deepEqual(first.composerReferences, [
    {
      kind: 'file',
      start: 0,
      end: '@prototype/index.html'.length,
      text: '@prototype/index.html',
    },
  ]);

  // Adding a second file appends inline on the same line and deduplicates existing tokens.
  const second = applyWorkbenchComposerInsert(
    { text: first.text, composerReferences: first.composerReferences },
    { contextPaths: ['prototype/index.html', 'src/app.ts'] },
    10_000,
  );
  assert.equal(second.changed, true);
  assert.equal(second.text, '@prototype/index.html @src/app.ts ');
  assert.deepEqual(second.composerReferences, [
    {
      kind: 'file',
      start: 0,
      end: '@prototype/index.html'.length,
      text: '@prototype/index.html',
    },
    {
      kind: 'file',
      start: '@prototype/index.html '.length,
      end: '@prototype/index.html @src/app.ts'.length,
      text: '@src/app.ts',
    },
  ]);
});

test('applyWorkbenchComposerInsert preserves existing references when appending prompt text and drops them on replace', () => {
  const base = applyWorkbenchComposerInsert(
    { text: '', composerReferences: undefined },
    { contextPaths: ['src/a.ts'] },
    10_000,
  );
  const appended = applyWorkbenchComposerInsert(
    { text: base.text, composerReferences: base.composerReferences },
    { contextPaths: ['src/b.ts'], text: '请帮我审查变更', mode: 'append' },
    10_000,
  );
  assert.equal(appended.text, '@src/a.ts\n\n@src/b.ts 请帮我审查变更');
  assert.equal(appended.composerReferences?.length, 2);
  assert.equal(
    appended.text.slice(
      appended.composerReferences![1]!.start,
      appended.composerReferences![1]!.end,
    ),
    '@src/b.ts',
  );

  const replaced = applyWorkbenchComposerInsert(
    { text: appended.text, composerReferences: appended.composerReferences },
    { text: '`@src/c.ts:L42`', mode: 'replace' },
    10_000,
  );
  assert.equal(replaced.text, '@src/c.ts:L42');
  assert.deepEqual(replaced.composerReferences, [
    {
      kind: 'file',
      start: 0,
      end: '@src/c.ts:L42'.length,
      text: '@src/c.ts:L42',
    },
  ]);
});

test('applyWorkbenchComposerInsert filters .. traversal segments and deduplicates contextPaths against inline text @path', () => {
  const traversal = applyWorkbenchComposerInsert(
    { text: '', composerReferences: undefined },
    {
      contextPaths: ['../secret.env', 'src/../escape.ts', 'src/safe.ts'],
      text: 'check @../secret.env and `@a/../b.ts` and `@src/safe.ts`',
    },
    10_000,
  );
  // ../secret.env and src/../escape.ts are dropped from contextPaths; src/safe.ts is already referenced in text so not duplicated.
  assert.equal(traversal.text, 'check @../secret.env and `@a/../b.ts` and @src/safe.ts');
  assert.deepEqual(traversal.composerReferences, [
    {
      kind: 'file',
      start: 'check @../secret.env and `@a/../b.ts` and '.length,
      end: 'check @../secret.env and `@a/../b.ts` and @src/safe.ts'.length,
      text: '@src/safe.ts',
    },
  ]);

  // Line-ranged @src/app.ts:L9 in text also deduplicates bare contextPaths ['src/app.ts'].
  const withLine = applyWorkbenchComposerInsert(
    { text: '', composerReferences: undefined },
    {
      contextPaths: ['src/app.ts'],
      text: 'inspect `@src/app.ts:L9`',
    },
    10_000,
  );
  assert.equal(withLine.text, 'inspect @src/app.ts:L9');
  assert.deepEqual(withLine.composerReferences, [
    {
      kind: 'file',
      start: 'inspect '.length,
      end: 'inspect @src/app.ts:L9'.length,
      text: '@src/app.ts:L9',
    },
  ]);
});
