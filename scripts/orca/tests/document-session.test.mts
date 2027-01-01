/**
 * @file Verifies text document session synchronization, persistence errors and teardown.
 * @implementation Checks that dirty edits are submitted immediately and the current document is never delivered before loading.
 * @updated 2027-01-01T02:34:55+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTextDocument } from '../sdk/document-session.js';
const codec = {
  decode: (content: { text: string }) => content.text,
  encode: (text: string) => ({ kind: 'text' as const, text }),
};
test('two sessions share content, deliver real initial state, flush edits and release subscriptions', async () => {
  const reports: unknown[] = [];
  const saved: string[] = [];
  const changes: unknown[] = [];
  const replacements: unknown[] = [];
  const doc = createTextDocument(
    {
      load: async () => codec.encode('start'),
      save: async (c) => {
        saved.push(c.text);
      },
      flush: async () => {},
    },
    (e) => reports.push(e),
  );
  const sub = doc.api.onDidChange((v) => changes.push(v));
  assert.deepEqual(changes, []);
  const first = await doc.api.session(codec);
  const second = await doc.api.session(codec);
  second.onReplace((v) => replacements.push(v));
  assert.deepEqual(changes, [{ version: 0, readOnly: false, content: codec.encode('start') }]);
  first.change('first');
  first.change('latest');
  assert.deepEqual(saved, ['first', 'latest']);
  assert.equal(second.value, 'latest');
  assert.deepEqual(replacements, ['first', 'latest']);
  sub.dispose();
  second.dispose();
  first.change('end');
  await first.flush();
  assert.equal(changes.length, 3);
  assert.equal(replacements.length, 2);
  assert.equal(reports.at(-1), null);
  doc.dispose();
  assert.throws(() => first.change('too late'), /closed/u);
  assert.throws(() => first.onReplace(() => {}), /closed/u);
});
test('a failed save is visible, rejects flush, and a later successful edit clears the error', async () => {
  let fail = true;
  const reports: unknown[] = [];
  const doc = createTextDocument(
    {
      load: async () => codec.encode(''),
      save: async () => {
        if (fail) throw new Error('storage full');
      },
      flush: async () => {},
    },
    (e) => reports.push(e),
  );
  const session = await doc.api.session(codec);
  session.change('keep dirty');
  await assert.rejects(session.flush(), /storage full/u);
  assert.equal(session.value, 'keep dirty');
  assert.match(String(reports.at(-1)), /storage full/u);
  fail = false;
  session.change('saved');
  await session.flush();
  assert.equal(reports.at(-1), null);
  doc.dispose();
});
