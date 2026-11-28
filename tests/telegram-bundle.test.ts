/**
 * @file 验证 grammY 主进程打包产物能够发出 Bot API 请求。
 * @implementation 使用与桌面相同的构建选项，通过隔离的回环 HTTP 端点验证带中止信号的请求。
 * @updated 2026-11-29T01:43:49+08:00
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { desktopMainBuildOptions } from '../scripts/desktop-main-build-options.mjs';

test('bundled Telegram requests accept grammY abort signals', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'atelier-telegram-bundle-'));
  const requests: [string | undefined, string | undefined][] = [];
  const localBot = createServer((request, response) => {
    requests.push([request.method, request.url]);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true, result: { username: 'fixture_bot' } }));
  });
  try {
    const listening = once(localBot, 'listening');
    localBot.listen(0, '127.0.0.1');
    await listening;
    const address = localBot.address();
    assert.ok(address && typeof address === 'object');
    const root = fileURLToPath(new URL('..', import.meta.url));
    const output = join(temporary, 'grammy.mjs');
    await build({
      ...desktopMainBuildOptions,
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        contents: [
          'import { Bot } from "grammy";',
          'export async function fetchBot(apiRoot) {',
          '  const bot = new Bot("0:fixture", { client: { apiRoot } });',
          '  return (await bot.api.getMe(AbortSignal.timeout(3000))).username;',
          '}',
        ].join('\n'),
      },
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node24',
      outfile: output,
    });
    const { fetchBot } = await import(pathToFileURL(output).href);
    assert.equal(await fetchBot(`http://127.0.0.1:${address.port}`), 'fixture_bot');
    assert.deepEqual(requests, [['POST', '/bot0:fixture/getMe']]);
  } finally {
    const closed = once(localBot, 'close');
    localBot.close();
    localBot.closeAllConnections();
    await closed;
    await rm(temporary, { recursive: true, force: true });
  }
});
