/**
 * @file 验证 Telegram 升级后的 HTML 渲染、统一主控面板、Gemini 语音转写与重启上线回执。
 * @implementation 使用隔离临时目录和模拟依赖测试 M1-M5 新增核心模块。
 * @updated 2026-12-02T23:02:00-06:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildHomeMenu, handleMenuAction, type MenuCommandStore } from '../desktop/channels/menu-commands.mjs';
import { SessionRouter } from '../desktop/channels/session-router.mjs';
import { createRemoteRebuildController } from '../desktop/channels/remote-rebuild.mjs';
import { formatTelegramHtml } from '../desktop/channels/telegram/format-html.mjs';
import { transcribeVoiceWithGemini } from '../server/modules/channels/voice-transcribe.js';

test('formatTelegramHtml safely converts Markdown to Telegram HTML subset', () => {
  const md = [
    '# 标题 <script>',
    '普通 **加粗** 与 `const x = a < b;`',
    '> 引用内容',
    '```ts',
    'const ok = 1 < 2 && 3 > 1;',
    '```',
    '[文档](https://example.com/a?x=1&y=2)',
  ].join('\n');
  const html = formatTelegramHtml(md);
  assert.ok(html.includes('<b>标题 &lt;script&gt;</b>'));
  assert.ok(html.includes('<b>加粗</b>'));
  assert.ok(html.includes('<code>const x = a &lt; b;</code>'));
  assert.ok(html.includes('<blockquote>引用内容</blockquote>'));
  assert.ok(html.includes('<pre><code>const ok = 1 &lt; 2 &amp;&amp; 3 &gt; 1;</code></pre>'));
  assert.ok(html.includes('<a href="https://example.com/a?x=1&amp;y=2">文档</a>'));
});

test('unified /menu panel switches sessions, updates model/effort/sync, and exports git diff', async () => {
  let currentModel = 'deepseek:deepseek-chat';
  let effort: 'low' | 'medium' | 'high' | 'max' | null = null;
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
        effort,
        mirrorDesktopReplies: mirror,
      },
    ],
    setMobileApproval: async ({ enabled }) => {
      mobileApproval = enabled;
    },
    updateChannelPreferences: async (input) => {
      if (input.effort !== undefined) effort = input.effort;
      if (input.mirrorDesktopReplies !== undefined) mirror = input.mirrorDesktopReplies;
    },
    listProjectSessions: async () => [
      { id: 'sess-11111111', projectId: 'proj-1', title: '当前会话', updatedAt: '2026-12-02T10:00:00Z' },
      { id: 'sess-22222222', projectId: 'proj-1', title: '历史调试会话', updatedAt: '2026-12-02T09:00:00Z' },
    ],
    listAvailableModels: async () => ({
      current: currentModel,
      models: [
        { id: 'deepseek:deepseek-chat', label: 'DeepSeek Chat' },
        { id: 'google:gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
      ],
    }),
    updateDefaultModel: async (model) => {
      currentModel = model;
    },
    getGitDiff: async (_pid, layer) => (layer === 'unstaged' ? 'diff --git a/a.ts b/a.ts\n+hello\n' : ''),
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
        if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { code: 0, output: 'main\n' };
        if (args[0] === 'rev-parse' && args[1] === '--short') return { code: 0, output: 'def5678\n' };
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
