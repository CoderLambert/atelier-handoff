/**
 * @file 回归测试 Telegram 前置配对鉴权、Token 脱敏、下载限流、单段 stopTyping、菜单校验、remote-rebuild 竞态与 PairingGuard 去重淘汰。
 * @implementation 覆盖未配对陌生私聊拦截、异常 Token 脱敏、流式下载体积上限、单段回复停止 typing、执行模式/模型稳定 ID 校验、并发 rebuild 锁与 pending 上限淘汰。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChannelBinding } from '#shared/channels/channels.js';
import { PairingGuard, type PairingBindingStore } from '../../desktop/channels/pairing-guard.mjs';
import {
  createRemoteRebuildController,
  resolveNpmBuildInvocation,
} from '../../desktop/channels/remote-rebuild.mjs';
import { TelegramAdapter } from '../../desktop/channels/telegram/adapter.mjs';
import { sanitizeTelegramError } from '../../desktop/channels/telegram/callback-codec.mjs';
import { handleConfigMenuAction } from '../../desktop/channels/telegram/menu-config.mjs';
import type { MenuCommandStore } from '../../desktop/channels/telegram/menu-types.mjs';
import { registerTelegramHandlers } from '../../desktop/channels/telegram/polling-handlers.mjs';
import type { TelegramClientOptions } from '../../desktop/channels/telegram/types.mjs';
import type { InboundMessage } from '../../desktop/channels/types.mjs';
import { Bot } from 'grammy/web';

function createMockBot(token: string, fetchImpl: typeof fetch): Bot {
  const bot = new Bot(token, {
    client: {
      fetch: fetchImpl as NonNullable<ConstructorParameters<typeof Bot>[1]>['client'] extends {
        fetch?: infer F;
      }
        ? F
        : never,
    },
  });
  bot.botInfo = {
    id: 999,
    is_bot: true,
    first_name: 'AtelierTestBot',
    username: 'atelier_test_bot',
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
    has_topics_enabled: false,
    allows_users_to_create_topics: false,
  } as Bot['botInfo'];
  return bot;
}

function createVoiceUpdate(chatId: number, updateId = 101) {
  return {
    update_id: updateId,
    message: {
      message_id: 55,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: 'private' as const, first_name: 'Stranger' },
      from: { id: chatId, is_bot: false, first_name: 'Stranger' },
      voice: {
        file_id: 'voice-file-1',
        file_unique_id: 'voice-uniq-1',
        duration: 3,
        mime_type: 'audio/ogg',
        file_size: 1024,
      },
    },
  };
}

function createPhotoUpdate(chatId: number, updateId = 102) {
  return {
    update_id: updateId,
    message: {
      message_id: 56,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: 'private' as const, first_name: 'Stranger' },
      from: { id: chatId, is_bot: false, first_name: 'Stranger' },
      photo: [
        {
          file_id: 'photo-file-1',
          file_unique_id: 'photo-uniq-1',
          width: 100,
          height: 100,
          file_size: 1024,
        },
      ],
    },
  };
}

test('sanitizeTelegramError redacts literal bot token and /bot<token> URL segments', () => {
  const token = '123456789:AAH_secret_token_value_1234567890';
  const err = new Error(
    `fetch failed for https://api.telegram.org/file/bot${token}/voice/file_1.oga with token ${token}`,
  );
  const sanitized = sanitizeTelegramError(err, token);
  assert.doesNotMatch(sanitized, /AAH_secret_token_value_1234567890/u);
  assert.match(sanitized, /\[REDACTED\]/u);
  const encoded = sanitizeTelegramError(
    new Error(`proxy error /bot${encodeURIComponent(token)}/file`),
    token,
  );
  assert.doesNotMatch(encoded, /AAH_secret_token_value_1234567890/u);
  assert.match(encoded, /\[REDACTED\]/u);
});

test('unpaired private voice message is blocked BEFORE file download and STT transcription', async () => {
  const token = '123456789:AAH_test_token_for_voice_guard';
  let fetchCalled = false;
  let transcribeCalled = false;
  const emitted: InboundMessage[] = [];
  const sent: Array<{ chatId: string; text: string }> = [];
  const typingEvents: string[] = [];

  const mockFetch: typeof fetch = async () => {
    fetchCalled = true;
    return new Response(JSON.stringify({ ok: true, result: { file_path: 'voice/a.oga' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const bot = createMockBot(token, mockFetch);
  const lifecycle: NonNullable<TelegramClientOptions['lifecycle']> & {
    listBindings: () => Promise<ChannelBinding[]>;
  } = {
    connectTelegram: async () => {},
    admitTelegram: async () => ({ paired: false, rejected: false }),
    nextTelegramDelivery: async () => [],
    claimTelegramDelivery: async () => false,
    finishTelegramDelivery: async () => {},
    stopTelegram: async () => false,
    reserveTelegramControl: async () => true,
    finishTelegramControl: async () => {},
    listBindings: async () => [],
    getChannelSession: async () => null,
    transcribeTelegramVoice: async () => {
      transcribeCalled = true;
      return { text: 'should not happen', model: 'gemini' };
    },
  };

  registerTelegramHandlers({
    bot,
    trimmed: token,
    me: bot.botInfo,
    identity: { botId: '999', generation: '11111111-1111-4111-8111-111111111111' },
    lifecycle,
    client: {
      fetch: mockFetch,
      lifecycle,
      translate: (key) => key,
    },
    emitMessage: async (inbound) => {
      emitted.push(inbound);
    },
    send: async (chatId, text) => {
      sent.push({ chatId, text });
      return { messageId: '1' };
    },
    startTyping: (chatId) => typingEvents.push(`start:${chatId}`),
    stopTyping: (chatId) => typingEvents.push(`stop:${chatId}`),
  });

  await bot.handleUpdate(createVoiceUpdate(777001));

  assert.equal(fetchCalled, false, 'unpaired voice must not download file from Telegram');
  assert.equal(transcribeCalled, false, 'unpaired voice must not invoke paid STT');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0]?.pairingOnly, true);
  assert.deepEqual(typingEvents, []);
});

test('unpaired private photo message is blocked BEFORE file download and attachment upload', async () => {
  const token = '123456789:AAH_test_token_for_photo_guard';
  let fetchCalled = false;
  let uploadCalled = false;
  const emitted: InboundMessage[] = [];

  const mockFetch: typeof fetch = async () => {
    fetchCalled = true;
    return new Response(JSON.stringify({ ok: true, result: { file_path: 'photos/a.jpg' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const bot = createMockBot(token, mockFetch);
  const lifecycle: NonNullable<TelegramClientOptions['lifecycle']> & {
    listBindings: () => Promise<ChannelBinding[]>;
  } = {
    connectTelegram: async () => {},
    admitTelegram: async () => ({ paired: false, rejected: false }),
    nextTelegramDelivery: async () => [],
    claimTelegramDelivery: async () => false,
    finishTelegramDelivery: async () => {},
    stopTelegram: async () => false,
    reserveTelegramControl: async () => true,
    finishTelegramControl: async () => {},
    listBindings: async () => [],
    getChannelSession: async () => ({ atelierSessionId: 'stale-session' }),
    uploadSessionAttachment: async () => {
      uploadCalled = true;
      return { id: 'att-1', name: 'a.jpg' };
    },
  };

  registerTelegramHandlers({
    bot,
    trimmed: token,
    me: bot.botInfo,
    identity: { botId: '999', generation: '11111111-1111-4111-8111-111111111111' },
    lifecycle,
    client: {
      fetch: mockFetch,
      lifecycle,
      translate: (key) => key,
    },
    emitMessage: async (inbound) => {
      emitted.push(inbound);
    },
    send: async () => ({ messageId: '1' }),
    startTyping: () => {},
    stopTyping: () => {},
  });

  await bot.handleUpdate(createPhotoUpdate(777002));

  assert.equal(fetchCalled, false, 'unpaired photo must not download file from Telegram');
  assert.equal(uploadCalled, false, 'unpaired photo must not upload attachment');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0]?.pairingOnly, true);
});

test('paired voice failure redacts bot token from error reply and always calls stopTyping in finally', async () => {
  const token = '987654321:AAH_super_secret_bot_token_xyz';
  const sent: Array<{ chatId: string; text: string }> = [];
  const typingEvents: string[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/getFile')) {
      return new Response(
        JSON.stringify({ ok: true, result: { file_id: 'voice-file-1', file_path: 'voice/a.oga' } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    throw new Error(`network error reaching https://api.telegram.org/file/bot${token}/voice/a.oga`);
  };

  const bot = createMockBot(token, mockFetch);
  const lifecycle: NonNullable<TelegramClientOptions['lifecycle']> & {
    listBindings: () => Promise<ChannelBinding[]>;
  } = {
    connectTelegram: async () => {},
    admitTelegram: async () => ({ paired: true, rejected: false }),
    nextTelegramDelivery: async () => [],
    claimTelegramDelivery: async () => false,
    finishTelegramDelivery: async () => {},
    stopTelegram: async () => false,
    reserveTelegramControl: async () => true,
    finishTelegramControl: async () => {},
    listBindings: async () => [
      {
        id: 'b-1',
        channel: 'telegram',
        chatId: '777003',
        label: 'Owner',
        username: null,
        createdAt: new Date().toISOString(),
      },
    ],
    getChannelSession: async () => ({ atelierSessionId: 'sess-1' }),
    transcribeTelegramVoice: async () => ({ text: 'hello', model: 'gemini' }),
  };

  registerTelegramHandlers({
    bot,
    trimmed: token,
    me: bot.botInfo,
    identity: { botId: '999', generation: '11111111-1111-4111-8111-111111111111' },
    lifecycle,
    client: {
      fetch: mockFetch,
      lifecycle,
      translate: (key) => key,
    },
    emitMessage: async () => {},
    send: async (chatId, text) => {
      sent.push({ chatId, text });
      return { messageId: '1' };
    },
    startTyping: (chatId) => typingEvents.push(`start:${chatId}`),
    stopTyping: (chatId) => typingEvents.push(`stop:${chatId}`),
  });

  await bot.handleUpdate(createVoiceUpdate(777003));

  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0]?.text ?? '', /AAH_super_secret_bot_token_xyz/u);
  assert.match(sent[0]?.text ?? '', /\[REDACTED\]/u);
  assert.deepEqual(typingEvents, ['start:777003', 'stop:777003']);
});

test('paired voice success stops typing in finally and download enforces streaming byte cap', async () => {
  const token = '987654321:AAH_stream_limit_token';
  const sent: Array<{ chatId: string; text: string }> = [];
  const typingEvents: string[] = [];
  let cancelCalled = false;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/getFile')) {
      return new Response(
        JSON.stringify({
          ok: true,
          result: { file_id: 'voice-file-1', file_path: 'voice/big.oga' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    assert.ok(init?.signal, 'download fetch must pass AbortSignal timeout');
    // Stream > 6MB in 1MB chunks without Content-Length header
    let emittedChunks = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (emittedChunks >= 8) {
          controller.close();
          return;
        }
        emittedChunks += 1;
        controller.enqueue(new Uint8Array(1_000_000));
      },
      cancel() {
        cancelCalled = true;
      },
    });
    return new Response(stream, { status: 200 });
  };

  const bot = createMockBot(token, mockFetch);
  const lifecycle: NonNullable<TelegramClientOptions['lifecycle']> & {
    listBindings: () => Promise<ChannelBinding[]>;
  } = {
    connectTelegram: async () => {},
    admitTelegram: async () => ({ paired: true, rejected: false }),
    nextTelegramDelivery: async () => [],
    claimTelegramDelivery: async () => false,
    finishTelegramDelivery: async () => {},
    stopTelegram: async () => false,
    reserveTelegramControl: async () => true,
    finishTelegramControl: async () => {},
    listBindings: async () => [
      {
        id: 'b-1',
        channel: 'telegram',
        chatId: '777004',
        label: 'Owner',
        username: null,
        createdAt: new Date().toISOString(),
      },
    ],
    getChannelSession: async () => ({ atelierSessionId: 'sess-1' }),
    transcribeTelegramVoice: async () => ({ text: 'ok', model: 'gemini' }),
  };

  registerTelegramHandlers({
    bot,
    trimmed: token,
    me: bot.botInfo,
    identity: { botId: '999', generation: '11111111-1111-4111-8111-111111111111' },
    lifecycle,
    client: {
      fetch: mockFetch,
      lifecycle,
      translate: (key) => key,
    },
    emitMessage: async () => {},
    send: async (chatId, text) => {
      sent.push({ chatId, text });
      return { messageId: '1' };
    },
    startTyping: (chatId) => typingEvents.push(`start:${chatId}`),
    stopTyping: (chatId) => typingEvents.push(`stop:${chatId}`),
  });

  await bot.handleUpdate(createVoiceUpdate(777004));

  assert.equal(cancelCalled, true, 'oversized stream must cancel reader early');
  assert.match(sent[0]?.text ?? '', /超过 6MB 限制/u);
  assert.deepEqual(typingEvents, ['start:777004', 'stop:777004']);
});

test('TelegramAdapter stops typing immediately after delivering a single-part (part === 0) reply', async () => {
  const token = '123456789:AAH_single_part_stop_typing';
  let delivered = false;
  let finishedResolve: (() => void) | undefined;
  const finishedPromise = new Promise<void>((res) => {
    finishedResolve = res;
  });

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/getMe')) {
      return new Response(
        JSON.stringify({
          ok: true,
          result: { id: 999, is_bot: true, first_name: 'TestBot', username: 'test_bot' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (
      url.includes('/deleteWebhook') ||
      url.includes('/setMyCommands') ||
      url.includes('/sendChatAction')
    ) {
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.includes('/getUpdates')) {
      return new Promise<Response>((_res, rej) => {
        if (init?.signal?.aborted) {
          rej(new Error('aborted'));
          return;
        }
        init?.signal?.addEventListener('abort', () => rej(new Error('aborted')), { once: true });
      });
    }
    if (url.includes('/sendMessage')) {
      return new Response(
        JSON.stringify({
          ok: true,
          result: { message_id: 42, date: 1, chat: { id: 777, type: 'private' } },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ ok: true, result: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const lifecycle: NonNullable<TelegramClientOptions['lifecycle']> = {
    connectTelegram: async () => {},
    admitTelegram: async () => ({ paired: true, rejected: false }),
    nextTelegramDelivery: async () => {
      if (delivered) return [];
      delivered = true;
      return [
        {
          id: '22222222-2222-4222-8222-222222222222',
          chatId: '777',
          sourceMessageId: null,
          part: 0,
          text: 'Single-part reply',
        },
      ];
    },
    claimTelegramDelivery: async () => true,
    finishTelegramDelivery: async () => {
      finishedResolve?.();
    },
    stopTelegram: async () => false,
    reserveTelegramControl: async () => true,
    finishTelegramControl: async () => {},
  };

  const adapter = new TelegramAdapter({
    fetch: mockFetch,
    lifecycle,
    translate: (key) => key,
  });

  const typingCalls: string[] = [];
  const origStart = adapter.startTyping.bind(adapter);
  const origStop = adapter.stopTyping.bind(adapter);
  adapter.startTyping = (chatId: string) => {
    typingCalls.push(`start:${chatId}`);
    origStart(chatId);
  };
  adapter.stopTyping = (chatId: string) => {
    typingCalls.push(`stop:${chatId}`);
    origStop(chatId);
  };

  try {
    await adapter.start(token);
    await finishedPromise;
    assert.deepEqual(typingCalls, ['start:777', 'stop:777']);
  } finally {
    await adapter.stop();
  }
});

test('TelegramAdapter editApproval ignores non-finite messageId safely', async () => {
  let editCalled = false;
  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/editMessageText')) {
      editCalled = true;
    }
    return new Response(JSON.stringify({ ok: true, result: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const adapter = new TelegramAdapter({
    fetch: mockFetch,
    translate: (key) => key,
  });
  // Attach mock bot to test editApproval directly
  (adapter as unknown as { bot: Bot }).bot = createMockBot('123:ABC', mockFetch);
  await adapter.editApproval('777', 'not-a-number', 'done');
  assert.equal(editCalled, false);
});

test('menu-config validates ChannelExecutionMode whitelist and uses stable model IDs', async () => {
  const setSessionCalls: Array<{ executionMode?: string }> = [];
  const updatedModels: string[] = [];
  let modelOrder = [
    { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' },
    { id: 'openai/gpt-5.2', label: 'GPT 5.2' },
  ];

  const store: MenuCommandStore = {
    getChannelSession: async () => ({
      channel: 'telegram',
      chatId: '100',
      bindingId: 'b-1',
      targetKind: 'project',
      projectId: 'p-1',
      atelierSessionId: 's-1',
      executionMode: 'edit',
      routeRevision: '1',
      assistantSessionId: null,
      workspacePath: '/tmp/work',
      updatedAt: new Date().toISOString(),
    }),
    setChannelSession: async (input) => {
      setSessionCalls.push({ executionMode: input.executionMode });
      return {
        channel: 'telegram',
        chatId: '100',
        bindingId: 'b-1',
        targetKind: 'project',
        projectId: 'p-1',
        atelierSessionId: 's-1',
        executionMode: input.executionMode ?? 'edit',
        routeRevision: '2',
        assistantSessionId: null,
        workspacePath: '/tmp/work',
        updatedAt: new Date().toISOString(),
      };
    },
    listAvailableModels: async () => ({
      current: 'claude-sonnet-4-5',
      models: modelOrder,
    }),
    updateSessionConfig: async (_sessionId, patch) => {
      if (patch.model) updatedModels.push(patch.model);
    },
  };

  // Invalid executionMode must be rejected (not passed to setChannelSession)
  await handleConfigMenuAction(store, {
    channel: 'telegram',
    chatId: '100',
    bindingId: 'b-1',
    action: 'am:xset:invalid_mode',
  });
  assert.equal(setSessionCalls.length, 0);

  // Render model list, then reverse model order before clicking second model button
  const listRes = await handleConfigMenuAction(store, {
    channel: 'telegram',
    chatId: '100',
    bindingId: 'b-1',
    action: 'am:mdl:0',
  });
  const gptButton = listRes?.menuButtons?.flat().find((btn) => btn.label.includes('GPT 5.2'));
  assert.ok(gptButton, 'expected GPT 5.2 button');
  assert.match(gptButton.data, /^am:mset:[a-zA-Z0-9_-]{1,50}$/u);
  assert.notEqual(gptButton.data, 'am:mset:1', 'must not use fragile numeric index');

  // Reorder models before user clicks button
  modelOrder = [...modelOrder].reverse();

  await handleConfigMenuAction(store, {
    channel: 'telegram',
    chatId: '100',
    bindingId: 'b-1',
    action: gptButton.data,
  });
  assert.deepEqual(updatedModels, ['openai/gpt-5.2']);
});

test('createRemoteRebuildController prevents concurrent trigger race during async resolveSourceDir', async () => {
  let resolveDir: ((value: string | undefined) => void) | undefined;
  let resolveCount = 0;
  let commandRuns = 0;

  const controller = createRemoteRebuildController({
    packaged: false,
    resolveSourceDir: () => {
      resolveCount += 1;
      return new Promise<string | undefined>((res) => {
        resolveDir = res;
      });
    },
    send: async () => {},
    restart: async () => {},
    flushDelayMs: 0,
    runCommand: async () => {
      commandRuns += 1;
      return { code: 0, output: '' };
    },
  });

  const firstPromise = controller.trigger('chat-1');
  const secondResult = await controller.trigger('chat-1');

  assert.match(secondResult, /正在进行中/u);
  assert.equal(
    resolveCount,
    1,
    'second concurrent trigger must be rejected before resolveSourceDir',
  );

  assert.ok(resolveDir);
  resolveDir(undefined);
  const firstResult = await firstPromise;
  assert.match(firstResult, /未找到 Atelier 源码目录/u);
  assert.equal(controller.isRunning(), false, 'lock must be released when sourceDir is missing');
  assert.equal(commandRuns, 0);
});

test('resolveNpmBuildInvocation uses cmd.exe /d /s /c on win32 to avoid Node 24 EINVAL', () => {
  const win = resolveNpmBuildInvocation('desktop:build', 'win32');
  assert.equal(win.command, 'cmd.exe');
  assert.deepEqual(win.args, ['/d', '/s', '/c', 'npm', 'run', 'desktop:build']);

  const unix = resolveNpmBuildInvocation('desktop:update-local', 'linux');
  assert.equal(unix.command, 'npm');
  assert.deepEqual(unix.args, ['run', 'desktop:update-local']);
});

test('PairingGuard deduplicates repeated pairing broadcasts for same chatId and evicts oldest beyond cap', async () => {
  const store: PairingBindingStore = {
    listBindings: async () => [],
    upsertBinding: async () => {
      throw new Error('unused');
    },
    deleteBinding: async () => false,
  };
  let nowMs = 1_000_000;
  const guard = new PairingGuard(store, () => nowMs, 60_000, 3);
  const broadcasts: string[] = [];
  guard.onPairingRequested((pairing) => broadcasts.push(pairing.chatId));

  const makeMsg = (chatId: string): InboundMessage => ({
    channel: 'telegram',
    chatId,
    messageId: '1',
    senderId: chatId,
    senderName: `User ${chatId}`,
    senderUsername: null,
    privateChat: true,
    text: 'hi',
    receivedAt: new Date(nowMs).toISOString(),
  });

  // Same chatId sends 3 messages within TTL -> only 1 broadcast
  await guard.checkAccess(makeMsg('chat-1'));
  await guard.checkAccess(makeMsg('chat-1'));
  await guard.checkAccess(makeMsg('chat-1'));
  assert.deepEqual(broadcasts, ['chat-1']);

  // Add chat-2, chat-3, chat-4 -> cap is 3 so chat-1 must be evicted
  nowMs += 1000;
  await guard.checkAccess(makeMsg('chat-2'));
  nowMs += 1000;
  await guard.checkAccess(makeMsg('chat-3'));
  nowMs += 1000;
  await guard.checkAccess(makeMsg('chat-4'));

  const pendingIds = guard.listPending('telegram').map((p) => p.chatId);
  assert.deepEqual(pendingIds, ['chat-2', 'chat-3', 'chat-4']);
});

test('unpaired media with slash-command caption still routes through admitTelegram with pairingOnly=true', async () => {
  const token = '123456789:AAH_caption_bypass_guard';
  let admitCalled = false;
  let reserveCalled = false;
  let fetchCalled = false;
  const emitted: InboundMessage[] = [];

  const mockFetch: typeof fetch = async () => {
    fetchCalled = true;
    return new Response('{}', { status: 200 });
  };
  const bot = createMockBot(token, mockFetch);
  const lifecycle: NonNullable<TelegramClientOptions['lifecycle']> & {
    listBindings: () => Promise<ChannelBinding[]>;
  } = {
    connectTelegram: async () => {},
    admitTelegram: async () => {
      admitCalled = true;
      return { paired: false, rejected: false };
    },
    nextTelegramDelivery: async () => [],
    claimTelegramDelivery: async () => false,
    finishTelegramDelivery: async () => {},
    stopTelegram: async () => false,
    reserveTelegramControl: async () => {
      reserveCalled = true;
      return true;
    },
    finishTelegramControl: async () => {},
    listBindings: async () => [],
    getChannelSession: async () => ({ atelierSessionId: 'stale' }),
    uploadSessionAttachment: async () => ({ id: 'att-1', name: 'a.jpg' }),
  };

  registerTelegramHandlers({
    bot,
    trimmed: token,
    me: bot.botInfo,
    identity: { botId: '999', generation: '11111111-1111-4111-8111-111111111111' },
    lifecycle,
    client: { fetch: mockFetch, lifecycle, translate: (key) => key },
    emitMessage: async (inbound) => {
      emitted.push(inbound);
    },
    send: async () => ({ messageId: '1' }),
    startTyping: () => {},
    stopTyping: () => {},
  });

  const update = createPhotoUpdate(777009, 209);
  await bot.handleUpdate({
    ...update,
    message: {
      ...update.message,
      caption: '/menu',
    },
  });

  assert.equal(fetchCalled, false);
  assert.equal(admitCalled, true, 'must route through admitTelegram');
  assert.equal(reserveCalled, false, 'slash-command caption must not enter control branch');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0]?.pairingOnly, true);
});

test('downloadTelegramFile rejects oversized Content-Length before reading body stream', async () => {
  const token = '123456789:AAH_content_length_guard';
  const sent: Array<{ chatId: string; text: string }> = [];
  let pullCalled = false;
  let cancelCalled = false;

  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/getFile')) {
      return new Response(
        JSON.stringify({
          ok: true,
          result: { file_id: 'voice-file-1', file_path: 'voice/huge.oga' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pullCalled = true;
          controller.close();
        },
        cancel() {
          cancelCalled = true;
        },
      },
      { highWaterMark: 0 },
    );
    return new Response(stream, {
      status: 200,
      headers: { 'content-length': String(10_000_000) },
    });
  };

  const bot = createMockBot(token, mockFetch);
  const lifecycle: NonNullable<TelegramClientOptions['lifecycle']> & {
    listBindings: () => Promise<ChannelBinding[]>;
  } = {
    connectTelegram: async () => {},
    admitTelegram: async () => ({ paired: true, rejected: false }),
    nextTelegramDelivery: async () => [],
    claimTelegramDelivery: async () => false,
    finishTelegramDelivery: async () => {},
    stopTelegram: async () => false,
    reserveTelegramControl: async () => true,
    finishTelegramControl: async () => {},
    listBindings: async () => [
      {
        id: 'b-1',
        channel: 'telegram',
        chatId: '777010',
        label: 'Owner',
        username: null,
        createdAt: new Date().toISOString(),
      },
    ],
    transcribeTelegramVoice: async () => ({ text: 'ok', model: 'gemini' }),
  };

  registerTelegramHandlers({
    bot,
    trimmed: token,
    me: bot.botInfo,
    identity: { botId: '999', generation: '11111111-1111-4111-8111-111111111111' },
    lifecycle,
    client: { fetch: mockFetch, lifecycle, translate: (key) => key },
    emitMessage: async () => {},
    send: async (chatId, text) => {
      sent.push({ chatId, text });
      return { messageId: '1' };
    },
    startTyping: () => {},
    stopTyping: () => {},
  });

  await bot.handleUpdate(createVoiceUpdate(777010, 210));

  assert.equal(pullCalled, false, 'must reject on Content-Length without pulling body stream');
  assert.equal(cancelCalled, true, 'must cancel body stream on oversized Content-Length');
  assert.match(sent[0]?.text ?? '', /超过 6MB 限制/u);
});

test('createRemoteRebuildController releases lock when resolveSourceDir rejects', async () => {
  const controller = createRemoteRebuildController({
    packaged: false,
    resolveSourceDir: async () => {
      throw new Error('disk failure');
    },
    send: async () => {},
    restart: async () => {},
    flushDelayMs: 0,
  });

  await assert.rejects(() => controller.trigger('chat-err'), /disk failure/u);
  assert.equal(controller.isRunning(), false, 'lock must be released when resolveSourceDir throws');
});

test('sanitizeTelegramError redacts double-URL-encoded, lowercase %3a, and JSON \\u003a bot tokens', () => {
  const token = '987654321:AAH_SecretToken_Value_1234567890';
  const doubleEncoded = encodeURIComponent(encodeURIComponent(token));
  const lowerEncoded = encodeURIComponent(token).toLowerCase();
  const jsonEscaped = token.replace(':', '\\u003a');

  const r1 = sanitizeTelegramError(new Error(`proxy /bot${doubleEncoded}/file`), token);
  const r2 = sanitizeTelegramError(new Error(`token=${lowerEncoded}`), token);
  const r3 = sanitizeTelegramError(new Error(`payload {"token":"${jsonEscaped}"}`), token);

  assert.equal(
    r1.includes('AAH_SecretToken_Value_1234567890'),
    false,
    `leaked double-encoded: ${r1}`,
  );
  assert.equal(r2.includes('aah_secrettoken_value_1234567890'), false, `leaked lowercase: ${r2}`);
  assert.equal(
    r3.includes('AAH_SecretToken_Value_1234567890'),
    false,
    `leaked json-escaped: ${r3}`,
  );
});

test('isPairedMediaChat fails closed when listBindings is absent even with stale getChannelSession', async () => {
  const token = '777777777:AAH_failclosed_secret_token_9876543210';
  let downloadCalled = false;
  const mockFetch = (async () => {
    downloadCalled = true;
    return new Response(Buffer.from('fake-audio'), { status: 200 });
  }) as unknown as typeof fetch;

  const bot = createMockBot(token, mockFetch);
  const emitted: InboundMessage[] = [];
  const lifecycle: NonNullable<TelegramClientOptions['lifecycle']> = {
    connectTelegram: async () => {},
    admitTelegram: async () => ({ paired: false, rejected: false }),
    nextTelegramDelivery: async () => [],
    claimTelegramDelivery: async () => false,
    finishTelegramDelivery: async () => {},
    stopTelegram: async () => false,
    reserveTelegramControl: async () => true,
    finishTelegramControl: async () => {},
    transcribeTelegramVoice: async () => ({ text: 'should-not-run', model: 'whisper' }),
    getChannelSession: async () => ({ atelierSessionId: 'stale-session-id' }),
  };

  registerTelegramHandlers({
    bot,
    trimmed: token,
    me: bot.botInfo,
    identity: { botId: '777', generation: '11111111-1111-4111-8111-111111111111' },
    lifecycle,
    client: { fetch: mockFetch, lifecycle, translate: (key) => key },
    emitMessage: async (inbound) => {
      emitted.push(inbound);
    },
    send: async () => ({ messageId: '1' }),
    startTyping: () => {},
    stopTyping: () => {},
  });

  await bot.handleUpdate(createVoiceUpdate(777020, 220));
  assert.equal(
    downloadCalled,
    false,
    'must fail closed and block media download without listBindings',
  );
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0]?.pairingOnly, true);
});
