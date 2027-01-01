/**
 * @file 验证 Telegram 升级后的 HTML 渲染、统一主控面板、Gemini 语音转写与重启上线回执。
 * @implementation 使用隔离临时目录和模拟依赖测试 M1-M5 新增核心模块。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildHomeMenu,
  handleMenuAction,
  type MenuCommandStore,
} from '../../desktop/channels/telegram/menu-commands.mjs';
import { SessionRouter } from '../../desktop/channels/session-router.mjs';
import { createRemoteRebuildController } from '../../desktop/channels/remote-rebuild.mjs';
import {
  formatTelegramHtml,
  hasRichMarkdown,
} from '../../desktop/channels/telegram/format-html.mjs';
import { TelegramAdapter } from '../../desktop/channels/telegram/adapter.mjs';
import { ChannelServerClient } from '../../desktop/channels/server-client.mjs';
import { transcribeVoiceWithGemini } from '../../server/modules/channels/voice-transcribe.js';
import {
  testVoiceSttConnection,
  transcribeAudio,
} from '../../server/modules/voice/stt/transcribe.js';

test('formatTelegramHtml safely converts Markdown, tables, and rules via markdown-it', () => {
  const md = [
    '# 标题 <script>',
    '普通 **加粗**、*斜体*、~~删除~~ 与 `const x = a < b;`',
    '',
    '---',
    '> 引用内容',
    '```ts',
    'const ok = 1 < 2 && 3 > 1;',
    '```',
    '| 项目 | 状态 |',
    '| :--- | :--- |',
    '| **操作系统** | Linux omarchy |',
    '| 内存 | 62 GiB |',
    '',
    '| 服务 | 端口 | 状态 |',
    '| --- | --- | --- |',
    '| API | 3000 | 运行中 |',
    '',
    '[文档](https://example.com/a?x=1&y=2)',
  ].join('\n');
  const html = formatTelegramHtml(md);
  assert.ok(html.includes('<b>标题 &lt;script&gt;</b>'));
  assert.ok(html.includes('<b>加粗</b>'));
  assert.ok(html.includes('<i>斜体</i>'));
  assert.ok(html.includes('<s>删除</s>'));
  assert.ok(html.includes('<code>const x = a &lt; b;</code>'));
  assert.ok(html.includes('──────────'));
  assert.ok(html.includes('<blockquote>引用内容</blockquote>'));
  assert.ok(
    html.includes(
      '<pre><code class="language-ts">const ok = 1 &lt; 2 &amp;&amp; 3 &gt; 1;</code></pre>',
    ),
  );
  assert.ok(html.includes('• <b>操作系统</b>：Linux omarchy'));
  assert.ok(html.includes('• <b>内存</b>：62 GiB'));
  assert.ok(html.includes('• <b>API</b>'));
  assert.ok(html.includes('  端口：3000'));
  assert.ok(html.includes('  状态：运行中'));
  assert.ok(!html.includes('| :--- |'));
  assert.ok(html.includes('<a href="https://example.com/a?x=1&amp;y=2">文档</a>'));

  assert.equal(hasRichMarkdown('已接收，等待执行。'), false);
  assert.equal(hasRichMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |'), true);
});

test('TelegramAdapter prefers sendRichMessage for rich Markdown and falls back to HTML sendMessage', async () => {
  const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
  let failRich = false;
  const mockFetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = url.split('/').pop() ?? '';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ method, body });
    if (method === 'getMe') {
      return new Response(
        JSON.stringify({
          ok: true,
          result: { id: 1, is_bot: true, first_name: 'Bot', username: 'atelier_bot' },
        }),
        { status: 200 },
      );
    }
    if (method === 'deleteWebhook' || method === 'setMyCommands') {
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    }
    if (method === 'getUpdates') {
      return new Response(JSON.stringify({ ok: true, result: [] }), { status: 200 });
    }
    if (method === 'sendRichMessage') {
      if (failRich) {
        return new Response(
          JSON.stringify({
            ok: false,
            error_code: 400,
            description: 'Bad Request: rich_message invalid',
          }),
          { status: 400 },
        );
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 101 } }), {
        status: 200,
      });
    }
    if (method === 'sendMessage') {
      return new Response(JSON.stringify({ ok: true, result: { message_id: 102 } }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
  }) as typeof fetch;

  const adapter = new TelegramAdapter({
    fetch: mockFetch,
    apiRoot: 'https://telegram.test',
    translate: (key) => key,
  });
  await adapter.start('123:test-token');
  try {
    const md = '### 状态\n| 项目 | 值 |\n| --- | --- |\n| CPU | 10% |';
    const richRes = await adapter.send('10001', md);
    assert.equal(richRes.messageId, '101');
    const richCall = calls.find((c) => c.method === 'sendRichMessage');
    assert.deepEqual(richCall?.body.rich_message, { markdown: md });

    failRich = true;
    const fallbackRes = await adapter.send('10001', md);
    assert.equal(fallbackRes.messageId, '102');
    const htmlCall = calls.filter((c) => c.method === 'sendMessage').at(-1);
    assert.equal(htmlCall?.body.parse_mode, 'HTML');
    assert.match(String(htmlCall?.body.text ?? ''), /• <b>CPU<\/b>：10%/);
  } finally {
    await adapter.stop();
  }
});

test('unified /menu panel switches sessions, updates model/effort/sync, and exports git diff', async () => {
  let currentModel = 'deepseek:deepseek-chat';
  let effort: 'off' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | undefined = undefined;
  let mirror = true;
  let mobileApproval = true;
  let activeSessionId = 'sess-11111111';

  const store: MenuCommandStore = {
    getChannelSession: async () => ({
      channel: 'telegram',
      chatId: '10001',
      targetKind: 'project',
      projectId: 'proj-1',
      atelierSessionId: activeSessionId,
      workspacePath: '/tmp/proj',
      routeRevision: '00000000-0000-4000-8000-000000000001',
      assistantSessionId: null,
      executionMode: 'edit',
      updatedAt: new Date().toISOString(),
    }),
    setChannelSession: async (input) => {
      if (input.target.kind === 'session') activeSessionId = input.target.sessionId;
      return {
        channel: 'telegram',
        chatId: '10001',
        targetKind: 'project',
        projectId: 'proj-1',
        atelierSessionId: activeSessionId,
        workspacePath: '/tmp/proj',
        routeRevision: '00000000-0000-4000-8000-000000000002',
        assistantSessionId: null,
        executionMode: input.executionMode ?? 'edit',
        updatedAt: new Date().toISOString(),
      };
    },
    listBindings: async () => [
      {
        id: 'bind-1',
        channel: 'telegram',
        chatId: '10001',
        label: 'Owner',
        username: 'owner',
        createdAt: new Date().toISOString(),
        mobileApproval,
        mirrorDesktopReplies: mirror,
      },
    ],
    setMobileApproval: async ({ enabled }) => {
      mobileApproval = enabled;
    },
    updateChannelPreferences: async (input) => {
      if (input.mirrorDesktopReplies !== undefined) mirror = input.mirrorDesktopReplies;
    },
    getSessionDraft: async () => ({
      model: currentModel,
      effort,
      mode: 'edit',
    }),
    updateSessionConfig: async (_sessionId, patch) => {
      if (patch.model !== undefined) {
        if (patch.model !== currentModel) effort = undefined;
        currentModel = patch.model;
      }
      if (patch.effort !== undefined) {
        effort = patch.effort ?? undefined;
      }
    },
    listProjectSessions: async () => [
      {
        id: 'sess-11111111',
        projectId: 'proj-1',
        title: '当前会话',
        updatedAt: '2026-12-02T10:00:00Z',
      },
      {
        id: 'sess-22222222',
        projectId: 'proj-1',
        title: '历史调试会话',
        updatedAt: '2026-12-02T09:00:00Z',
      },
    ],
    listAvailableModels: async () => ({
      current: currentModel,
      models: [
        { id: 'deepseek:deepseek-chat', label: 'DeepSeek Chat' },
        { id: 'google:gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
      ],
    }),
    getGitDiff: async (_pid, layer) =>
      layer === 'unstaged' ? 'diff --git a/a.ts b/a.ts\n+hello\n' : '',
  };

  const home = buildHomeMenu();
  assert.equal(home.menuButtons?.length, 2);

  const sel = await handleMenuAction(store, {
    channel: 'telegram',
    chatId: '10001',
    bindingId: 'bind-1',
    action: 'am:sel:sess-22222222',
  });
  assert.equal(activeSessionId, 'sess-22222222');
  assert.match(sel.replyText, /sess-222/);

  const mset = await handleMenuAction(store, {
    channel: 'telegram',
    chatId: '10001',
    bindingId: 'bind-1',
    action: 'am:mset:1',
  });
  assert.equal(currentModel, 'google:gemini-2.5-flash');
  assert.match(mset.replyText, /gemini-2\.5-flash/);

  await handleMenuAction(store, {
    channel: 'telegram',
    chatId: '10001',
    bindingId: 'bind-1',
    action: 'am:eset:high',
  });
  assert.equal(effort, 'high');

  await handleMenuAction(store, {
    channel: 'telegram',
    chatId: '10001',
    bindingId: 'bind-1',
    action: 'am:sync:0',
  });
  assert.equal(mirror, false);

  const diffRes = await handleMenuAction(store, {
    channel: 'telegram',
    chatId: '10001',
    bindingId: 'bind-1',
    action: 'am:git:diff',
  });
  assert.ok(diffRes.document);
  assert.match(diffRes.document!.content, /\+hello/);
});

test('transcribeVoiceWithGemini uses GEMINI_API_KEY fallback and parses transcript', async () => {
  const prev = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  try {
    let calledUrl = '';
    const result = await transcribeVoiceWithGemini(
      { config: () => ({ providers: [] }) as never },
      { audioBase64: Buffer.from('fake-ogg').toString('base64'), mimeType: 'audio/ogg' },
      (async (url: string | URL) => {
        calledUrl = String(url);
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '帮我看一下今天的定时任务状态' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch,
    );
    assert.ok(calledUrl.includes('gemini-2.5-flash:generateContent'));
    assert.equal(result.text, '帮我看一下今天的定时任务状态');
  } finally {
    if (prev === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prev;
  }
});

test('remote rebuild persists and consumes post-restart online receipt once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-rebuild-receipt-'));
  try {
    const sent: string[] = [];
    const controller = createRemoteRebuildController({
      packaged: false,
      flushDelayMs: 0,
      receiptDir: dir,
      resolveSourceDir: async () => '/repo/atelier',
      send: async (_chatId, text) => {
        sent.push(text);
      },
      restart: async () => {},
      runCommand: async (_cmd, args) => {
        if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref')
          return { code: 0, output: 'main\n' };
        if (args[0] === 'rev-parse' && args[1] === '--short')
          return { code: 0, output: 'def5678\n' };
        return { code: 0, output: '' };
      },
    });
    await controller.trigger('999');
    while (controller.isRunning()) await new Promise((r) => setTimeout(r, 10));
    await controller.notifyOnlineIfPending();
    await controller.notifyOnlineIfPending();
    const onlineNotices = sent.filter((m) => m.includes('桌面应用已重启上线'));
    assert.equal(onlineNotices.length, 1);
    assert.match(onlineNotices[0]!, /main @ def5678/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SessionRouter routes /menu and am:* callbacks to unified menuButtons', async () => {
  const router = new SessionRouter(
    {
      getChannelSession: async () => null,
      resolveChannelSession: async () => {
        throw new Error('should not resolve');
      },
      setChannelSession: async () => {
        throw new Error('should not set');
      },
      listSchedules: async () => [],
      getSchedule: async () => {
        throw new Error('unused');
      },
      listScheduleRuns: async () => [],
      runScheduleNow: async () => {
        throw new Error('unused');
      },
      updateSchedule: async () => {
        throw new Error('unused');
      },
    },
    (key) => key,
  );
  const res = await router.routeMessage(
    {
      channel: 'telegram',
      chatId: '10001',
      messageId: '1',
      senderId: '10001',
      senderName: 'Owner',
      senderUsername: '@owner',
      privateChat: true,
      text: '/menu',
      receivedAt: new Date().toISOString(),
    },
    'bind-1',
  );
  assert.equal(res.kind, 'command');
  assert.equal(res.command, '/menu');
  assert.equal(res.menuButtons?.length, 2);
});

test('ChannelServerClient exposes transcribeTelegramVoice and uploadSessionAttachment for TelegramAdapter', () => {
  const client = new ChannelServerClient(() => undefined);
  assert.equal(typeof client.transcribeTelegramVoice, 'function');
  assert.equal(typeof client.uploadSessionAttachment, 'function');
});

test('transcribeAudio supports OpenAI-compatible Whisper protocol and connectivity probe', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedAuth = String(
      (init?.headers as Record<string, string> | undefined)?.Authorization ?? '',
    );
    if (capturedUrl.endsWith('/models')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ text: '来自 Whisper 的语音转写' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  const store = {
    config: () => ({
      gateway: 'http://127.0.0.1:8080',
      model: 'openai:gpt-5',
      maxTurns: 10,
      timeoutMs: 60000,
      providers: [
        {
          id: 'groq-stt',
          name: 'Groq',
          protocol: 'openai-chat' as const,
          baseUrl: 'https://api.groq.com/openai/v1',
          authScheme: 'bearer' as const,
          apiKeyEnv: 'GROQ_TEST_KEY',
          discovery: 'static' as const,
          models: ['whisper-large-v3-turbo'],
          enabled: true,
        },
      ],
      voiceStt: {
        protocol: 'openai-whisper' as const,
        providerId: 'groq-stt',
        model: 'whisper-large-v3-turbo',
        language: 'zh',
      },
    }),
  };

  process.env.GROQ_TEST_KEY = 'gsk_test_123';
  try {
    const res = await transcribeAudio(
      store,
      { audioBase64: Buffer.from('fake-ogg').toString('base64'), mimeType: 'audio/ogg' },
      fakeFetch,
    );
    assert.equal(res.protocol, 'openai-whisper');
    assert.equal(res.model, 'whisper-large-v3-turbo');
    assert.equal(res.text, '来自 Whisper 的语音转写');
    assert.equal(capturedUrl, 'https://api.groq.com/openai/v1/audio/transcriptions');
    assert.equal(capturedAuth, 'Bearer gsk_test_123');

    const probe = await testVoiceSttConnection(store.config(), {}, fakeFetch);
    assert.equal(probe.ok, true);
    assert.equal(probe.protocol, 'openai-whisper');
    assert.equal(probe.model, 'whisper-large-v3-turbo');
  } finally {
    delete process.env.GROQ_TEST_KEY;
  }
});
