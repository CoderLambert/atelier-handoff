/**
 * @file 验证长消息和思考正文的分批加载与资源释放。
 * @implementation 模拟真实分页契约、UTF-16 字符边界、分片失败和会话卸载。
 * @updated 2027-01-01T14:20:00+08:00
 */
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { transcriptBodyOptions } from '../transcript-bodies';
import type { TranscriptContentReference } from '../transcript-receipt-binding';
import type { TranscriptContentPage } from '@shared/sessions/performance/reads';

const scope = {
  sessionId: 'session',
  projectId: 'project',
  generation: '1',
  instanceId: 'runtime',
};

function reference(contentId: string, utf16Length: number): TranscriptContentReference {
  return { contentId, utf16Length, revision: 1, format: 'reference', preview: 'preview' };
}

function reply(ref: TranscriptContentReference, offset: number, text: string) {
  const end = offset + text.length;
  const page: TranscriptContentPage = {
    scope,
    version: 1,
    contentId: ref.contentId,
    revision: ref.revision,
    offset,
    text,
    utf16Length: ref.utf16Length,
    nextOffset: end === ref.utf16Length ? null : end,
  };
  return Response.json(page);
}

test('a failed Unicode page retries from its prior offset and warm cache reuses it', async (t) => {
  const client = new QueryClient();
  t.after(() => client.clear());
  const text = '第一段🟢第二段🟣最后一段';
  const ref = reference('message', text.length);
  let fail = true;
  const offsets: number[] = [];
  t.mock.method(globalThis, 'fetch', (input: string) => {
    const offset = Number(new URL(input, 'http://localhost').searchParams.get('offset'));
    offsets.push(offset);
    if (offset > 0 && fail) {
      fail = false;
      return Promise.resolve(
        Response.json({ error: { code: 'SESSION_TRANSCRIPT_NOT_READY' } }, { status: 503 }),
      );
    }
    return Promise.resolve(
      reply(ref, offset, offset === 0 ? text.slice(0, 5) : text.slice(offset)),
    );
  });
  const params = transcriptBodyOptions(scope, ref);
  const partial = await client.fetchQuery(params);
  assert.equal(partial.body.status, 'error');
  assert.equal(partial.body.text, '第一段🟢');
  assert.equal(partial.body.loadedLength, 5);
  const done = await client.fetchQuery({ ...params, staleTime: 0 });
  assert.equal(done.body.status, 'complete');
  assert.equal(done.body.text, text);
  assert.deepEqual(offsets, [0, 5, 5]);
  assert.deepEqual(await client.fetchQuery(params), done);
  assert.deepEqual(offsets, [0, 5, 5]);
});

test('a large body loads at most four pages per batch and explicitly continues past the retained chunk', async (t) => {
  const client = new QueryClient();
  t.after(() => client.clear());
  const pageLength = 30_000;
  const text = Array.from({ length: 11 }, (_, i) =>
    String.fromCodePoint(0x1f600 + i).repeat(pageLength / 2),
  ).join('');
  const ref = reference('thinking', text.length);
  let count = 0;
  t.mock.method(globalThis, 'fetch', (input: string) => {
    const offset = Number(new URL(input, 'http://localhost').searchParams.get('offset'));
    count++;
    return Promise.resolve(reply(ref, offset, text.slice(offset, offset + pageLength)));
  });
  const params = { ...transcriptBodyOptions(scope, ref), staleTime: 0 };
  const first = await client.fetchQuery(params);
  assert.equal(first.body.status, 'partial');
  assert.equal(count, 4);
  assert.equal(first.body.text, text.slice(0, pageLength * 4));
  const limit = await client.fetchQuery(params);
  assert.equal(limit.body.status, 'limit');
  assert.equal(limit.body.start, 0);
  assert.equal(limit.body.text, text.slice(0, limit.body.loadedLength));
  const done = await client.fetchQuery(params);
  assert.equal(done.body.status, 'complete');
  assert.equal(done.body.start, limit.body.loadedLength);
  assert.equal(done.body.loadedLength, text.length);
  assert.equal(limit.body.text + done.body.text, text);
  assert.equal(count, 11);
});

test('only three content reads run concurrently and switching cancels queued and in-flight reads', async (t) => {
  const client = new QueryClient();
  t.after(() => client.clear());
  const started: string[] = [];
  const aborted: string[] = [];
  let active = 0;
  let peak = 0;
  t.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => {
    const id = new URL(input, 'http://localhost').pathname.split('/').at(-1) ?? '';
    started.push(id);
    active++;
    peak = Math.max(peak, active);
    return new Promise<Response>((resolve, reject) => {
      if (id === 'new') {
        active--;
        resolve(reply(reference(id, 2), 0, 'OK'));
        return;
      }
      init?.signal?.addEventListener(
        'abort',
        () => {
          active--;
          aborted.push(id);
          reject(init.signal?.reason);
        },
        { once: true },
      );
    });
  });

  const watchers = Array.from({ length: 6 }, (_, index) => {
    const observer = new QueryObserver(
      client,
      transcriptBodyOptions(scope, reference('old-' + index, 20)),
    );
    return observer.subscribe(() => undefined);
  });
  await setImmediate();
  assert.equal(started.length, 3);
  for (const stop of watchers) stop();
  const next = await client.fetchQuery(transcriptBodyOptions(scope, reference('new', 2)));
  assert.deepEqual(started, ['old-0', 'old-1', 'old-2', 'new']);
  assert.deepEqual(aborted, ['old-0', 'old-1', 'old-2']);
  assert.equal(peak, 3);
  assert.equal(next.body.text, 'OK');
});
