/**
 * @file 在真实 Chromium 中验证语音播报迷你控制条的五态交互、倍速菜单、进度轨道、无障碍节奏、双语与宽窄/明暗布局。
 * @implementation 通过 Playwright component project 与 component-bundle 打包 TtsMiniPlayerBar 与 voice-tts 样式，结合受控 fetch/Audio 桩覆盖单段、多段、暂停恢复、倍速切换、自动播放拦截与错误重试。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, mountComponentBundle } from '#e2e/drivers/component-bundle.js';

interface TtsTestHarness {
  player: {
    play: (request: Record<string, unknown>) => Promise<void>;
    stop: () => void;
  };
  setLanguage: (lang: string) => Promise<void>;
  setTheme: (theme: string | null) => void;
  setWidth: (width: number) => void;
  setPlayMode: (mode: 'ok' | 'blocked') => void;
  triggerEnded: () => void;
  getPlaybackRate: () => number | null;
  getOpenSettingsCount: () => number;
  resolveNextSynth: () => void;
  setFetchBehavior: (behavior: 'ok' | 'hold' | 'network-error' | 'config-error') => void;
}

declare global {
  interface Window {
    __ttsHarness?: TtsTestHarness;
  }
}

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { TtsMiniPlayerBar, voiceTtsPlayer } from '@features/voice-tts';
  import { initializeUiLanguage, uiI18n } from '@/i18n';

  let openSettingsCount = 0;
  let playMode = 'ok';
  let lastAudio = null;
  let synthPendingResolvers = [];

  class MockAudio {
    constructor(src) {
      this.src = src;
      this.playbackRate = 1;
      this.currentTime = 0;
      this.onended = null;
      this.onerror = null;
      lastAudio = this;
    }
    canPlayType() {
      return 'probably';
    }
    play() {
      if (playMode === 'blocked') {
        playMode = 'ok';
        return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
      }
      return Promise.resolve();
    }
    pause() {}
  }
  window.Audio = MockAudio;

  window.__fetchBehavior = 'ok';
  const origFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === '/api/bootstrap') {
      return new Response(JSON.stringify({ csrfToken: 'test-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === '/api/voice/synthesize') {
      const behavior = window.__fetchBehavior;
      if (behavior === 'hold') {
        await new Promise((resolve, reject) => {
          const finish = () => {
            init?.signal?.removeEventListener('abort', onAbort);
            resolve();
          };
          const onAbort = () => {
            const idx = synthPendingResolvers.indexOf(finish);
            if (idx >= 0) synthPendingResolvers.splice(idx, 1);
            reject(new DOMException('Aborted', 'AbortError'));
          };
          init?.signal?.addEventListener('abort', onAbort, { once: true });
          synthPendingResolvers.push(finish);
        });
      } else if (behavior === 'network-error') {
        throw new TypeError('Failed to fetch');
      } else if (behavior === 'config-error') {
        return new Response(
          JSON.stringify({
            error: {
              code: 'TTS_UNAVAILABLE',
              message: '未检测到可用的 Google Gemini 语音播报密钥，请在「设置 → 语音」配置。',
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]), {
        status: 200,
        headers: { 'Content-Type': 'audio/wav' },
      });
    }
    return origFetch(input, init);
  };

  window.__ttsHarness = {
    player: voiceTtsPlayer,
    setLanguage: async (lang) => {
      await uiI18n.changeLanguage(lang);
    },
    setTheme: (theme) => {
      if (theme) document.documentElement.setAttribute('data-theme', theme);
      else document.documentElement.removeAttribute('data-theme');
    },
    setWidth: (width) => {
      const box = document.getElementById('host-box');
      if (box) box.style.width = width + 'px';
    },
    setPlayMode: (mode) => { playMode = mode; },
    triggerEnded: () => lastAudio?.onended?.(),
    getPlaybackRate: () => lastAudio?.playbackRate ?? null,
    getOpenSettingsCount: () => openSettingsCount,
    resolveNextSynth: () => {
      while (synthPendingResolvers.length > 0) {
        const fn = synthPendingResolvers.shift();
        if (fn) fn();
      }
    },
    setFetchBehavior: (behavior) => {
      window.__fetchBehavior = behavior;
    },
  };

  await initializeUiLanguage();
  await uiI18n.changeLanguage('zh-CN');
  createRoot(document.getElementById('app')).render(
    <TooltipProvider>
      <div id="host-box" style={{ width: '760px', margin: '16px auto' }}>
        <TtsMiniPlayerBar onOpenVoiceSettings={() => { openSettingsCount += 1; }} />
      </div>
    </TooltipProvider>,
  );
`;

test('TtsMiniPlayerBar covers single/multi chunk, speed menu, autoplay blocked, error retry/settings, i18n, and responsive layout', async ({
  page,
}) => {
  const voiceCss = await readFile(
    path.join(FRONTEND_ROOT, 'src/features/voice-tts/voice-tts.css'),
    'utf8',
  );
  await page.setViewportSize({ width: 1280, height: 800 });

  const mounted = await mountComponentBundle(page, {
    entryCode: ENTRY_CODE,
    headHtml: `<style>
      *, *::before, *::after { box-sizing: border-box; }
      :root {
        --ui-card: #ffffff;
        --ui-foreground: #141518;
        --ui-muted-foreground: #595d66;
        --ui-border: #e4e5e9;
        --ui-border-subtle: #eff0f3;
        --ui-primary: #18181b;
        --ui-primary-foreground: #ffffff;
        --ui-destructive: #dc2626;
        --ui-shadow: rgb(15 18 28 / 0.07);
        --ui-size-xs: 1.75rem;
        --ui-size-sm: 2rem;
        --ui-icon-size: 1rem;
      }
      :root[data-theme='midnight'] {
        --ui-card: #16181d;
        --ui-foreground: #f3f4f6;
        --ui-muted-foreground: #9ca3af;
        --ui-border-subtle: #262932;
        --ui-primary: #60a5fa;
        --ui-destructive: #f87171;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
      ${voiceCss}
    </style>`,
  });

  try {
    await page.waitForFunction(() => Boolean(window.__ttsHarness));

    // 1. Idle: region bar is not rendered
    expect(await page.locator('[role="region"]').count()).toBe(0);

    // 2. Single-chunk short reply: loading shows 合成中 + excerpt + 取消合成, NO chunk count, NO speed menu
    await page.evaluate(() => {
      window.__ttsHarness?.setFetchBehavior('hold');
      void window.__ttsHarness?.player.play({
        messageId: 'm-short',
        rawText: '这是一条单段短回复。',
      });
    });

    const bar = page.locator('.tts-mini-bar');
    await bar.waitFor({ state: 'visible' });
    expect(await bar.getAttribute('data-status')).toBe('loading');
    expect(await page.locator('.tts-mini-bar__status').textContent()).toBe('合成中');
    expect(await page.locator('.tts-mini-bar__excerpt').textContent()).toBe('这是一条单段短回复。');
    expect(await page.locator('.tts-mini-bar__chunk-count').count()).toBe(0);
    expect(await page.locator('.tts-mini-bar__speed').count()).toBe(0);
    expect(await page.getByRole('button', { name: '取消合成' }).count()).toBe(1);
    expect(await page.locator('[role="progressbar"]').getAttribute('aria-valuenow')).toBeNull();
    expect(await page.locator('[role="progressbar"]').getAttribute('aria-valuetext')).toBe(
      '合成中',
    );
    const loadingHeight = await bar.evaluate((el) => el.getBoundingClientRect().height);
    expect(loadingHeight).toBeGreaterThanOrEqual(40);
    expect(loadingHeight).toBeLessThanOrEqual(44);

    // Cancel synthesis returns to idle
    await page.getByRole('button', { name: '取消合成' }).click();
    await bar.waitFor({ state: 'detached' });

    // 3. Multi-chunk (17-chunk) long reply
    const longReply = Array.from(
      { length: 17 },
      (_, i) =>
        `第${String(i + 1)}段较长的语音播报测试文本，用于验证多段合成与分段进度显示是否清晰准确，同时确保每段独立切分以便完整模拟长回复在控制条中的加载与播放体验。`,
    ).join('\n\n');

    await page.evaluate((text) => {
      window.__ttsHarness?.setFetchBehavior('hold');
      void window.__ttsHarness?.player.play({
        messageId: 'm-long',
        rawText: text,
        config: {
          engine: 'openai-compatible',
          gatewayMode: 'plan',
          speed: 1,
          autoPlay: false,
          autoPlayMaxChars: 1500,
          codeBlockMode: 'skip',
          stripLinks: true,
        },
      });
    }, longReply);

    await bar.waitFor({ state: 'visible' });
    const totalChunksAttr = Number(
      await page.locator('[role="progressbar"]').getAttribute('aria-valuemax'),
    );
    expect(totalChunksAttr).toBeGreaterThanOrEqual(10);
    expect(await page.locator('.tts-mini-bar__chunk-count').count()).toBe(0);
    const loadingExcerpt = await page.locator('.tts-mini-bar__excerpt').textContent();
    expect(loadingExcerpt).toContain('第1段');

    // Resolve chunk 0 -> playing
    await page.evaluate(() => {
      window.__ttsHarness?.setFetchBehavior('ok');
      window.__ttsHarness?.resolveNextSynth();
    });
    await page.waitForFunction(
      () => document.querySelector('.tts-mini-bar')?.getAttribute('data-status') === 'playing',
    );
    expect(await page.locator('.tts-mini-bar__chunk-count').count()).toBe(1);
    expect(await page.locator('.tts-mini-bar__chunk-count').textContent()).toBe(
      `1 / ${String(totalChunksAttr)}`,
    );
    const playingHeight = await bar.evaluate((el) => el.getBoundingClientRect().height);
    expect(playingHeight).toBe(loadingHeight);

    // Advance to chunk 2
    const statusBeforeChunk2 = await page.locator('[role="status"]').textContent();
    await page.evaluate(() => {
      window.__ttsHarness?.triggerEnded();
    });
    await page.waitForFunction(
      () => document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') === '2',
    );
    expect(await page.locator('[role="status"]').textContent()).toBe(statusBeforeChunk2);
    expect(await page.locator('[role="progressbar"]').getAttribute('aria-valuetext')).toBe(
      `第 2 / ${String(totalChunksAttr)} 段`,
    );

    // 4. Pause / Resume / Speed dropdown menu + keyboard Esc focus return
    await page.getByRole('button', { name: '暂停播放' }).click();
    expect(await bar.getAttribute('data-status')).toBe('paused');
    expect(await page.locator('.tts-mini-bar__status').textContent()).toBe('已暂停');

    const speedTrigger = page.locator('.tts-mini-bar__speed');
    await speedTrigger.click();
    expect(await page.getByRole('menuitemradio').count()).toBe(5);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() =>
      document.activeElement?.classList.contains('tts-mini-bar__speed'),
    );

    await speedTrigger.click();
    await page.getByRole('menuitemradio', { name: '1.5×' }).click();
    expect(await speedTrigger.textContent()).toContain('1.5×');
    expect(await page.evaluate(() => window.__ttsHarness?.getPlaybackRate())).toBe(1.5);
    expect(await page.locator('[role="progressbar"]').getAttribute('aria-valuenow')).toBe('2');

    await page.getByRole('button', { name: '继续播放' }).click();
    expect(await bar.getAttribute('data-status')).toBe('playing');

    // 5. Autoplay blocked state
    await page.evaluate(() => {
      window.__ttsHarness?.setPlayMode('blocked');
      void window.__ttsHarness?.player.play({
        messageId: 'm-blocked',
        rawText: '自动播报受限测试内容',
        isAutoPlay: true,
      });
    });
    await page.waitForFunction(
      () => document.querySelector('.tts-mini-bar')?.getAttribute('data-status') === 'blocked',
    );
    expect(await page.locator('.tts-mini-bar__status').textContent()).toBe('已拦截');
    expect(await page.locator('.tts-mini-bar__excerpt').count()).toBe(0);
    await page.getByRole('button', { name: '播放', exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector('.tts-mini-bar')?.getAttribute('data-status') === 'playing',
    );

    // 6. Network failure -> user-friendly error + retry succeeds
    await page.evaluate(() => {
      window.__ttsHarness?.setFetchBehavior('network-error');
      void window.__ttsHarness?.player.play({
        messageId: 'm-net-err',
        rawText: '断网重试测试内容',
      });
    });
    await page.waitForFunction(
      () => document.querySelector('.tts-mini-bar')?.getAttribute('data-status') === 'error',
    );
    const alertText = await page.locator('[role="alert"]').textContent();
    expect(alertText).toContain('播报失败');
    expect(alertText).toContain('网络不可用');
    expect(alertText).not.toContain('Failed to fetch');
    expect(await page.getByRole('button', { name: '打开语音设置' }).count()).toBe(0);

    // Failing retry restores keyboard focus to the retry button
    await page.getByRole('button', { name: '重试' }).click();
    await page.waitForFunction(
      () =>
        document.querySelector('.tts-mini-bar')?.getAttribute('data-status') === 'error' &&
        document.activeElement?.textContent?.trim() === '重试',
    );

    await page.evaluate(() => {
      window.__ttsHarness?.setFetchBehavior('ok');
    });
    await page.getByRole('button', { name: '重试' }).click();
    await page.waitForFunction(
      () => document.querySelector('.tts-mini-bar')?.getAttribute('data-status') === 'playing',
    );

    // 7. Config error shows Voice Settings button & invokes callback; verify English & dark/narrow layout
    await page.evaluate(() => {
      window.__ttsHarness?.setFetchBehavior('config-error');
      void window.__ttsHarness?.player.play({
        messageId: 'm-cfg-err',
        rawText: '未配置密钥测试内容',
      });
    });
    await page.waitForFunction(
      () => document.querySelector('.tts-mini-bar')?.getAttribute('data-status') === 'error',
    );
    await page.getByRole('button', { name: '打开语音设置' }).click();
    expect(await page.evaluate(() => window.__ttsHarness?.getOpenSettingsCount())).toBe(1);
    expect(await page.getByRole('button', { name: '重试' }).count()).toBe(0);

    // Switch to English + dark theme + narrow width (< 560px)
    await page.evaluate(async () => {
      await window.__ttsHarness?.setLanguage('en-US');
      window.__ttsHarness?.setTheme('midnight');
      window.__ttsHarness?.setWidth(460);
    });
    await page.waitForFunction(() =>
      document.querySelector('[role="alert"]')?.textContent?.includes('Playback failed'),
    );
    expect(await page.getByRole('button', { name: 'Voice settings' }).count()).toBe(1);
    const narrowErrorHeight = await bar.evaluate((el) => el.getBoundingClientRect().height);
    expect(narrowErrorHeight).toBeGreaterThanOrEqual(40);

    // Verify narrow playing state hides excerpt and shows status badge
    await page.evaluate(() => {
      window.__ttsHarness?.setFetchBehavior('ok');
      void window.__ttsHarness?.player.play({
        messageId: 'm-narrow-play',
        rawText: 'Short English playback sentence for narrow viewport check.',
      });
    });
    await page.waitForFunction(
      () => document.querySelector('.tts-mini-bar')?.getAttribute('data-status') === 'playing',
    );
    expect(await page.locator('.tts-mini-bar__excerpt').isVisible()).toBe(false);
    expect(await page.locator('.tts-mini-bar__status--narrow-only').isVisible()).toBe(true);
    expect(await page.locator('.tts-mini-bar__status--narrow-only').textContent()).toBe('Playing');
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
