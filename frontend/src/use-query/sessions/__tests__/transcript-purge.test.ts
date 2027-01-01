/**
 * @file 验证会话删除和撤权后的查询清理。
 * @implementation 模拟当前会话与其他选择的不同资源，核对旧结果与在途请求同时释放。
 * @updated 2027-01-01T14:00:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { applyAcceptedDeletion } from '@/use-query/session-deletions/apply-accepted-deletion';
import { listenTranscriptEvents } from '../transcript-events';
import { receiptEpoch, receiptQueryKey } from '../transcript-receipt-cache';
import { transcriptQueryKey } from '../transcript-query';

function scopedKeys(sessionId: string) {
  const scope = { sessionId, projectId: 'project', instanceId: 'instance', generation: 'g1' };
  return {
    scope,
    keys: [
      transcriptQueryKey(sessionId, scope.projectId),
      ['transcript-body', sessionId, 'example'],
      ['transcript-questions', sessionId, 'example'],
      ['snapshot', sessionId, 'window', 'project'],
      receiptQueryKey(scope, 'tool', receiptEpoch(scope, 'tool')),
    ],
  };
}

function fixture() {
  const client = new QueryClient();
  const current = scopedKeys('session');
  const other = scopedKeys('other');
  for (const key of [...current.keys, ...other.keys]) client.setQueryData(key, 'visible');
  const key = current.keys[1];
  assert(key);
  let aborted = false;
  let resolve: (value: string) => void = () => {};
  const late = client.fetchQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      new Promise<string>((done) => {
        resolve = done;
        signal.addEventListener('abort', () => {
          aborted = true;
        });
      }),
  });
  return {
    client,
    complete: async () => {
      resolve('late');
      await assert.rejects(late);
      assert(aborted);
      for (const key of current.keys) assert.equal(client.getQueryData(key), undefined);
      for (const key of other.keys) assert.equal(client.getQueryData(key), 'visible');
    },
  };
}

test('accepted deletion halts bounded reads and removes session caches', async () => {
  const { client, complete } = fixture();
  try {
    applyAcceptedDeletion(client, ['session']);
    await complete();
  } finally {
    client.clear();
  }
});

test('only an authorization SSE notification clears the currently affected scope', async () => {
  const { client, complete } = fixture();
  try {
    const source = new EventTarget();
    let refreshed = 0;
    listenTranscriptEvents(source, client, () => refreshed++);
    const data = JSON.stringify({ payload: { sessionId: 'session' } });
    source.dispatchEvent(new MessageEvent('transcript.changed', { data }));
    assert.equal(refreshed, 0);
    assert.equal(client.getQueryData(transcriptQueryKey('session', 'project')), 'visible');
    source.dispatchEvent(new MessageEvent('transcript.authorization-changed', { data }));
    assert.equal(refreshed, 1);
    await complete();
  } finally {
    client.clear();
  }
});
