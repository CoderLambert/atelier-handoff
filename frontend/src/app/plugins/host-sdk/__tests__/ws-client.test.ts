/**
 * @file 验证 PluginStreamingWsClient 对 onOpened / onChunk / onEnd / onError 回调的统一异常隔离与告警上报。
 * @implementation 使用可控 FakeWebSocket 注入各类回调同步/异步抛错，断言 WS 监听不被击穿、错误经 console.warn 记录并路由至 onError，且流控 ACK 与同通道其他流不受影响。
 * @updated 2026-12-25T20:15:00-08:00
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import type { PluginWsClientFrame, PluginWsServerFrame } from '@shared/plugins';
import { PluginStreamingWsClient, type MinimalWebSocket } from '../ws-client';

class FakeWebSocket implements MinimalWebSocket {
  readyState = 1;
  readonly sentFrames: PluginWsClientFrame[] = [];
  closedWith: { code?: number; reason?: string } | null = null;
  private readonly openListeners = new Set<() => void>();
  private readonly closeListeners = new Set<() => void>();
  private readonly errorListeners = new Set<() => void>();
  private readonly messageListeners = new Set<(event: { readonly data?: unknown }) => void>();

  send(data: string): void {
    this.sentFrames.push(JSON.parse(data) as PluginWsClientFrame);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closedWith = { code, reason };
  }

  addEventListener(type: 'open' | 'close' | 'error', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { readonly data?: unknown }) => void): void;
  addEventListener(
    type: 'open' | 'close' | 'error' | 'message',
    listener: (() => void) | ((event: { readonly data?: unknown }) => void),
  ): void {
    if (type === 'open') this.openListeners.add(listener as () => void);
    else if (type === 'close') this.closeListeners.add(listener as () => void);
    else if (type === 'error') this.errorListeners.add(listener as () => void);
    else this.messageListeners.add(listener as (event: { readonly data?: unknown }) => void);
  }

  emitServerFrame(frame: PluginWsServerFrame): void {
    const data = JSON.stringify(frame);
    for (const listener of this.messageListeners) {
      listener({ data });
    }
  }

  emitClose(): void {
    this.readyState = 3;
    for (const listener of this.closeListeners) {
      listener();
    }
  }
}

async function flushMicrotasks(turns = 10): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

let originalWarn: typeof console.warn;
let warnCalls: unknown[][];

beforeEach(() => {
  warnCalls = [];
  originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnCalls.push(args);
  };
});

afterEach(() => {
  console.warn = originalWarn;
});

function createClientWithFakeSocket(): {
  client: PluginStreamingWsClient;
  getSocket: () => FakeWebSocket;
} {
  let socket: FakeWebSocket | null = null;
  const client = new PluginStreamingWsClient({
    requestTicket: async () => ({
      wsPath: '/api/plugins/ws',
      ticket: 'a'.repeat(64),
      expiresAt: Date.now() + 60_000,
      protocol: 'atelier.plugin.v1',
    }),
    createSocket: () => {
      socket = new FakeWebSocket();
      queueMicrotask(() => {
        socket?.emitServerFrame({
          type: 'ready',
          pluginId: 'demo.plugin',
          projectId: null,
          windowBytes: 65536,
        });
      });
      return socket;
    },
    resolveWsUrl: (path) => `ws://127.0.0.1:4317${path}`,
    readyTimeoutMs: 500,
  });

  return {
    client,
    getSocket: () => {
      assert.ok(socket, 'expected FakeWebSocket to be created');
      return socket;
    },
  };
}

describe('PluginStreamingWsClient callback error isolation', () => {
  test('isolates synchronous throw in onOpened, logs warning, notifies onError, and keeps WS listener alive', async () => {
    const { client, getSocket } = createClientWithFakeSocket();
    const errors: Array<{ readonly code: string; readonly message: string }> = [];
    const chunks: unknown[] = [];

    const sub = await client.openStream(
      'demo.plugin',
      null,
      'stream.test',
      {},
      {
        onOpened: () => {
          throw new Error('onOpened exploded');
        },
        onChunk: (chunk) => {
          chunks.push(chunk);
        },
        onError: (err) => {
          errors.push(err);
        },
      },
    );

    const ws = getSocket();
    assert.doesNotThrow(() => {
      ws.emitServerFrame({ type: 'stream.opened', streamId: sub.streamId });
    });

    assert.equal(warnCalls.length, 1, 'should log a warning when onOpened throws');
    assert.equal(errors.length, 1, 'should notify onError when onOpened throws');
    assert.match(errors[0]?.message ?? '', /onOpened exploded/u);

    // Subsequent chunk on the same WS channel must still be delivered
    ws.emitServerFrame({
      type: 'stream.chunk',
      streamId: sub.streamId,
      data: { seq: 1 },
      bytes: 12,
    });
    await flushMicrotasks();
    assert.deepEqual(chunks, [{ seq: 1 }]);
  });

  test('isolates sync and async errors in onChunk, logs warning, notifies onError, and preserves stream.ack flow control', async () => {
    const { client, getSocket } = createClientWithFakeSocket();
    const errors: Array<{ readonly code: string; readonly message: string }> = [];
    const received: unknown[] = [];

    const sub = await client.openStream(
      'demo.plugin',
      null,
      'stream.chunks',
      {},
      {
        onChunk: async (chunk) => {
          if (chunk === 'sync-boom') {
            throw new Error('sync chunk failure');
          }
          if (chunk === 'async-boom') {
            await Promise.resolve();
            throw new Error('async chunk failure');
          }
          received.push(chunk);
        },
        onError: (err) => {
          errors.push(err);
        },
      },
    );

    const ws = getSocket();
    ws.emitServerFrame({
      type: 'stream.chunk',
      streamId: sub.streamId,
      data: 'sync-boom',
      bytes: 10,
    });
    ws.emitServerFrame({
      type: 'stream.chunk',
      streamId: sub.streamId,
      data: 'async-boom',
      bytes: 20,
    });
    ws.emitServerFrame({
      type: 'stream.chunk',
      streamId: sub.streamId,
      data: 'ok-chunk',
      bytes: 30,
    });
    await flushMicrotasks(20);

    assert.equal(warnCalls.length, 2, 'should log warnings for both chunk handler errors');
    assert.equal(errors.length, 2, 'should notify onError for both chunk handler errors');
    assert.match(errors[0]?.message ?? '', /sync chunk failure/u);
    assert.match(errors[1]?.message ?? '', /async chunk failure/u);
    assert.deepEqual(received, ['ok-chunk']);

    const ackFrames = ws.sentFrames.filter((f) => f.type === 'stream.ack');
    assert.equal(ackFrames.length, 3, 'stream.ack must still be sent for all 3 chunks');
  });

  test('isolates throw in onEnd, logs warning, and notifies onError without unhandled rejection', async () => {
    const { client, getSocket } = createClientWithFakeSocket();
    const errors: Array<{ readonly code: string; readonly message: string }> = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      const sub = await client.openStream(
        'demo.plugin',
        null,
        'stream.end',
        {},
        {
          onChunk: () => {},
          onEnd: () => {
            throw new Error('onEnd exploded');
          },
          onError: (err) => {
            errors.push(err);
          },
        },
      );

      const ws = getSocket();
      ws.emitServerFrame({ type: 'stream.end', streamId: sub.streamId, result: { done: true } });
      await flushMicrotasks(15);

      assert.equal(unhandled.length, 0, 'onEnd throw must not cause unhandledRejection');
      assert.equal(warnCalls.length, 1, 'should log warning when onEnd throws');
      assert.equal(errors.length, 1, 'should notify onError when onEnd throws');
      assert.match(errors[0]?.message ?? '', /onEnd exploded/u);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  test('isolates throw inside onError on stream.error and failAllStreams so WS listener and sibling streams survive', async () => {
    const { client, getSocket } = createClientWithFakeSocket();
    const siblingChunks: unknown[] = [];
    const siblingErrors: Array<{ readonly code: string; readonly message: string }> = [];

    const badSub = await client.openStream(
      'demo.plugin',
      null,
      'stream.bad',
      {},
      {
        onChunk: () => {},
        onError: () => {
          throw new Error('onError itself exploded');
        },
      },
    );
    const siblingSub = await client.openStream(
      'demo.plugin',
      null,
      'stream.sibling',
      {},
      {
        onChunk: (chunk) => {
          siblingChunks.push(chunk);
        },
        onError: (err) => {
          siblingErrors.push(err);
        },
      },
    );

    const ws = getSocket();
    assert.doesNotThrow(() => {
      ws.emitServerFrame({
        type: 'stream.error',
        streamId: badSub.streamId,
        error: { code: 'WORKER_FAIL', message: 'worker crashed' },
      });
    });

    assert.equal(warnCalls.length, 1, 'should log warning when onError throws on stream.error');

    // Sibling stream still receives chunks
    ws.emitServerFrame({
      type: 'stream.chunk',
      streamId: siblingSub.streamId,
      data: 'still-alive',
      bytes: 11,
    });
    await flushMicrotasks();
    assert.deepEqual(siblingChunks, ['still-alive']);

    // Open another bad stream, then close the socket to test failAllStreams isolation
    await client.openStream(
      'demo.plugin',
      null,
      'stream.bad2',
      {},
      {
        onChunk: () => {},
        onError: () => {
          throw new Error('failAllStreams onError exploded');
        },
      },
    );
    assert.doesNotThrow(() => {
      ws.emitClose();
    });

    assert.equal(warnCalls.length, 2, 'should log warning when onError throws in failAllStreams');
    assert.equal(siblingErrors.length, 1, 'sibling stream must still receive close error');
    assert.equal(siblingErrors[0]?.code, 'PLUGIN_WS_CLOSED');
  });

  test('isolates async rejections returned from onOpened and onError without unhandledRejection', async () => {
    const { client, getSocket } = createClientWithFakeSocket();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      const receivedErrors: Array<{ readonly code: string; readonly message: string }> = [];
      const sub = await client.openStream(
        'demo.plugin',
        null,
        'stream.async-open-err',
        {},
        {
          onOpened: (async () => {
            throw new Error('async onOpened failed');
          }) as () => void,
          onChunk: () => {},
          onError: (async (err) => {
            receivedErrors.push(err);
            throw new Error('async onError failed');
          }) as (error: { readonly code: string; readonly message: string }) => void,
        },
      );

      const ws = getSocket();
      ws.emitServerFrame({ type: 'stream.opened', streamId: sub.streamId });
      await flushMicrotasks(20);

      assert.equal(
        unhandled.length,
        0,
        'async onOpened/onError rejections must not cause unhandledRejection',
      );
      assert.equal(receivedErrors.length, 1, 'async onOpened rejection must notify onError');
      assert.match(receivedErrors[0]?.message ?? '', /async onOpened failed/u);
      assert.equal(
        warnCalls.length,
        2,
        'should log warnings for both async onOpened and async onError rejections',
      );
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  test('isolates sync throws and async rejections in worker.event listeners with warning logs', async () => {
    const { client, getSocket } = createClientWithFakeSocket();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      const received: string[] = [];
      await client.subscribeEvents('demo.plugin', null, () => {
        throw new Error('sync worker.event boom');
      });
      await client.subscribeEvents('demo.plugin', null, (async () => {
        throw new Error('async worker.event boom');
      }) as () => void);
      await client.subscribeEvents('demo.plugin', null, (ev) => {
        received.push(ev.event);
      });

      const ws = getSocket();
      assert.doesNotThrow(() => {
        ws.emitServerFrame({ type: 'worker.event', event: 'demo.ping', payload: { ok: true } });
      });
      await flushMicrotasks(20);

      assert.deepEqual(received, ['demo.ping'], 'sibling event listener must still receive event');
      assert.equal(unhandled.length, 0, 'async worker.event rejection must not be unhandled');
      assert.equal(
        warnCalls.length,
        2,
        'both sync throw and async rejection in worker.event listeners must log warnings',
      );
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
