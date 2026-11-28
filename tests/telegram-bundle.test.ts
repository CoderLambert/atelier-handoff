/**
 * @file 验证 grammY 主进程打包产物能够发出 Bot API 请求。
 * @implementation 在回环 HTTP 端点验证打包后使用标准 Fetch，并覆盖安全的连接错误。
 * @updated 2026-11-29T01:52:00+08:00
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
import { TelegramAdapter } from '../desktop/channels/telegram/telegram-adapter.mjs';

test('bundled Telegram adapter probes, polls, sends and stops with standard Fetch', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'atelier-telegram-bundle-'));
  const requests: [string | undefined, string | undefined][] = [];
  const botUser = { id: 1, is_bot: true, first_name: 'Fixture', username: 'fixture_bot' };
  let updateDelivered = false;
  const localBot = createServer((request, response) => {
    requests.push([request.method, request.url]);
    const method = request.url?.split('/').at(-1);
    let result: unknown;
    if (method === 'getMe') result = botUser;
    else if (method === 'deleteWebhook') result = true;
    else if (method === 'sendMessage') result = { message_id: 42 };
    else if (method === 'getUpdates') {
      result = updateDelivered
        ? []
        : [
            {
              update_id: 1,
              message: {
                message_id: 3,
                date: 1_700_000_000,
                chat: { id: 2, type: 'private', first_name: 'Tester' },
                from: { id: 2, is_bot: false, first_name: 'Tester' },
                text: 'fixture update',
              },
            },
            ...[
              {
                chat: { id: -4, type: 'supergroup', title: 'Group' },
                from: { id: 2, is_bot: false, first_name: 'Tester' },
              },
              {
                chat: { id: 2, type: 'private', first_name: 'Tester' },
                from: { id: 3, is_bot: false, first_name: 'Other' },
              },
              {
                chat: { id: 2, type: 'private', first_name: 'Tester' },
                from: { id: 2, is_bot: true, first_name: 'Bot' },
              },
            ].map((sender, index) => ({
              update_id: index + 2,
              message: {
                message_id: index + 4,
                date: 1_700_000_000,
                text: 'non-private fixture',
                ...sender,
              },
            })),
          ];
      updateDelivered = true;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: result !== undefined, result }));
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
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        contents: [
          'import { TelegramAdapter } from "./desktop/channels/telegram/telegram-adapter.mts";',
          'export async function fetchBot(apiRoot) {',
          '  const bot = new TelegramAdapter({ apiRoot, fetch, translate: key => key });',
          '  const tested = await bot.testConnection("0:fixture");',
          '  const {promise, resolve, reject} = Promise.withResolvers();',
          '  const updates = [];',
          '  bot.onMessage(async (message) => {',
          '    updates.push(message);',
          '    if (updates.length !== 4) return;',
          '    try { resolve({message: updates[0], privateFlags: updates.map(item => item.privateChat), sent: await bot.send(updates[0].chatId, "fixture reply")}); }',
          '    catch (error) { reject(error); }',
          '  });',
          '  const timer = setTimeout(() => reject(new Error("No polled update")), 4000);',
          '  try {',
          '    await bot.start("0:fixture");',
          '    return {tested, received: await promise};',
          '  } finally {',
          '    clearTimeout(timer);',
          '    await bot.stop();',
          '  }',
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
    const result = await fetchBot(`http://127.0.0.1:${address.port}`);
    assert.deepEqual(result.tested, {
      ok: true,
      botUsername: '@fixture_bot',
      error: null,
    });
    assert.equal(result.received.message.chatId, '2');
    assert.equal(result.received.message.text, 'fixture update');
    assert.deepEqual(result.received.privateFlags, [true, false, false, false]);
    assert.equal(result.received.sent.messageId, '42');
    for (const method of ['getMe', 'deleteWebhook', 'getUpdates', 'sendMessage'])
      assert.ok(
        requests.some(([verb, path]) => verb === 'POST' && path === `/bot0:fixture/${method}`),
      );
  } finally {
    const closed = once(localBot, 'close');
    localBot.close();
    localBot.closeAllConnections();
    await closed;
    await rm(temporary, { recursive: true, force: true });
  }
});

test('Chromium TLS failures are classified without exposing the Bot URL', async () => {
  const token = '0:fixture';
  const adapter = new TelegramAdapter({
    async fetch(input) {
      throw new Error(`net::ERR_CERT_AUTHORITY_INVALID for ${String(input)}`);
    },
    translate: (key, values) => (values ? `${key}:${values.code}` : key),
  });
  const result = await adapter.testConnection(token);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'host.channels.telegramCertificate:ERR_CERT_AUTHORITY_INVALID');
  assert.ok(!result.error.includes(token));
});
