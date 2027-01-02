/**
 * @file 验证搜索 broker 超限上传的连接收尾。
 * @implementation 通过真实 Unix socket 分段发送声明及 chunked 超限体，检查稳定的 413 与零上游调用。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { startSearchSkillBroker } from '../../server/infra/skills/search-broker.js';

for (const chunked of [false, true]) {
  test(`broker drains a segmented oversized upload before returning 413: chunked=${chunked}`, async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-broker-upload-'));
    const upstream = t.mock.method(globalThis, 'fetch', async () => {
      throw new Error('oversized input must not reach upstream');
    });
    const broker = await startSearchSkillBroker(root, new AbortController().signal, false);
    try {
      const socket = connect(broker.socketPath);
      const response = new Promise<string>((resolve, reject) => {
        let text = '';
        socket.on('data', (chunk: Buffer) => {
          text += chunk.toString();
        });
        socket.once('end', () => resolve(text));
        socket.once('error', reject);
        socket.setTimeout(5000, () => socket.destroy(new Error('upload timed out')));
      });
      try {
        const headers = chunked ? 'Transfer-Encoding: chunked' : 'Content-Length: 65537';
        socket.write(
          `POST /api/v1/skills/multi-search-engine/quote HTTP/1.1\r\nHost: 127.0.0.1:17863\r\n${headers}\r\n\r\n`,
        );
        await delay(30);
        if (chunked) socket.write('10001\r\n');
        socket.write('x'.repeat(65537));
        await delay(30);
        if (chunked) socket.write('\r\n0\r\n\r\n');
        const text = await response;
        assert.match(text, /^HTTP\/1\.1 413 /);
        assert.match(text, /BROKER_REQUEST_TOO_LARGE/);
        assert.equal(upstream.mock.callCount(), 0);
      } finally {
        socket.destroy();
      }
    } finally {
      await broker.close();
      await rm(root, { recursive: true, force: true });
    }
  });
}
