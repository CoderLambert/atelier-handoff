/**
 * @file 验证 grammY 主进程打包产物能够发出 Bot API 请求。
 * @implementation 在回环 HTTP 端点验证打包后使用标准 Fetch，并覆盖安全的连接错误。
 * @updated 2026-12-02T10:00:00-06:00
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
    else if (method === 'deleteWebhook' || method === 'setMyCommands') result = true;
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
          '    if (updates.length !== 3) return;',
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
    assert.deepEqual(result.received.privateFlags, [true, false, false]);
    assert.equal(result.received.sent.messageId, '42');
    for (const method of ['getMe', 'deleteWebhook', 'getUpdates', 'sendMessage', 'setMyCommands'])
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

test('private menu registration and callback dispatch use grammY without accepting group callbacks', async () => {
  const requests: { method: string; payload: unknown }[] = [];
  const receivedAll = new AbortController();
  const phoneToken = 'a'.repeat(32) + '.' + 'b'.repeat(22);
  const from = { id: 2, is_bot: false, first_name: 'Tester' };
  const message = { message_id: 7, date: 1_700_000_000, chat: { id: 2, type: 'private' }, from };
  const updates = [
    {
      update_id: 1,
      message: {
        ...message,
        text: '/projects@other_bot',
        entities: [{ type: 'bot_command', offset: 0, length: 19 }],
      },
    },
    {
      update_id: 2,
      message: {
        ...message,
        text: '/projects',
        entities: [{ type: 'bot_command', offset: 0, length: 9 }],
      },
    },
    {
      update_id: 3,
      callback_query: {
        id: 'group',
        from,
        message: { ...message, chat: { id: -2, type: 'group' } },
        data: 'at:p:demo',
        chat_instance: 'group',
      },
    },
    {
      update_id: 4,
      callback_query: { id: 'private', from, message, data: 'at:p:demo', chat_instance: 'private' },
    },
    ...[
      { id: 'phone-group', from, target: { id: -2, type: 'group' } },
      { id: 'phone-other', from: { ...from, id: 9 }, target: message.chat },
      { id: 'phone-owner', from, target: message.chat },
    ].map((callback, index) => ({
      update_id: index + 5,
      callback_query: {
        id: callback.id,
        from: callback.from,
        message: { ...message, chat: callback.target },
        data: `ap:a:${phoneToken}`,
        chat_instance: callback.id,
      },
    })),
    { update_id: 8, message: { ...message, text: 'hello' } },
  ];
  let polled = false;
  const adapter = new TelegramAdapter({
    async fetch(input, init) {
      const method =
        (typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url)
          .split('/')
          .at(-1) ?? '';
      const payload: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
      requests.push({ method, payload });
      let result: unknown = true;
      if (method === 'getMe')
        result = { id: 1, is_bot: true, first_name: 'Bot', username: 'fixture_bot' };
      else if (method === 'getUpdates') {
        result = polled ? [] : updates;
        polled = true;
      } else if (method === 'sendMessage') result = { message_id: 8 };
      return Response.json({ ok: true, result });
    },
    translate: (key, _values, locale) => (locale ? `${locale}:${key}` : key),
  });
  const received: { text: string; choice: unknown; privateChat: boolean | undefined }[] = [];
  const approvals: unknown[] = [];
  adapter.onMessage(async ({ chatId, text, projectAction, privateChat, approvalAction }) => {
    if (approvalAction) {
      approvals.push(approvalAction);
      await adapter.sendApproval(chatId, 'Review the command', approvalAction.token, {
        allow: 'Allow once',
        deny: 'Deny',
      });
      return;
    }
    received.push({ text, choice: projectAction, privateChat });
    if (text === '/projects' && !projectAction) {
      await adapter.sendProjectChoices(chatId, 'Pick a project', [
        { label: 'Demo', action: { kind: 'project', projectId: 'demo' } },
      ]);
    }
    if (text === 'hello') receivedAll.abort();
  });
  const timer = AbortSignal.timeout(3000);
  try {
    await adapter.start('0:fixture');
    await Promise.race([
      new Promise<void>((resolve) => {
        if (receivedAll.signal.aborted) resolve();
        else receivedAll.signal.addEventListener('abort', () => resolve(), { once: true });
      }),
      new Promise<void>((_, reject) =>
        timer.addEventListener('abort', () => reject(timer.reason), { once: true }),
      ),
    ]);
  } finally {
    await adapter.stop();
  }
  assert.deepEqual(received, [
    { text: '/projects', choice: undefined, privateChat: true },
    { text: '/projects', choice: { kind: 'project', projectId: 'demo' }, privateChat: true },
    { text: 'hello', choice: undefined, privateChat: true },
  ]);
  const commands = ['projects', 'tasks', 'status', 'new', 'stop', 'rebuild'];
  const suffixes = ['Projects', 'Tasks', 'Status', 'New', 'Stop', 'Rebuild'];
  assert.deepEqual(
    requests.filter(({ method }) => method === 'setMyCommands').map(({ payload }) => payload),
    (['en', 'zh-CN'] as const).map((locale) => ({
      commands: commands.map((command, i) => ({
        command,
        description: `${locale}:host.channels.telegramCommand${suffixes[i]}`,
      })),
      scope: { type: 'all_private_chats' },
      ...(locale === 'zh-CN' ? { language_code: 'zh' } : {}),
    })),
  );
  assert.deepEqual(
    requests.filter(({ method }) => method === 'answerCallbackQuery').map(({ payload }) => payload),
    ['group', 'private', 'phone-group', 'phone-other', 'phone-owner'].map((id) => ({
      callback_query_id: id,
    })),
  );
  assert.ok(
    requests.some(
      ({ method, payload }) =>
        method === 'getUpdates' &&
        JSON.stringify(payload).includes('"allowed_updates":["message","callback_query"]'),
    ),
  );
  assert.deepEqual(requests.find(({ method }) => method === 'sendMessage')?.payload, {
    chat_id: '2',
    text: 'Pick a project',
    reply_markup: { inline_keyboard: [[{ text: 'Demo', callback_data: 'at:p:demo' }]] },
  });
  assert.deepEqual(approvals, [{ decision: 'allow', token: phoneToken }]);
  assert.deepEqual(requests.filter(({ method }) => method === 'sendMessage').at(-1)?.payload, {
    chat_id: '2',
    text: 'Review the command',
    protect_content: true,
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Allow once', callback_data: `ap:a:${phoneToken}` },
          { text: 'Deny', callback_data: `ap:d:${phoneToken}` },
        ],
      ],
    },
  });
});
