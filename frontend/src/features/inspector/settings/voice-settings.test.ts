/**
 * @file 验证语音设置页的标签页隔离、草稿保存/恢复、结果过期、显式保存与预设删除对话框交互。
 * @implementation 在隔离 Chromium 与回环语音配置替身中渲染 VoiceSettingsPanel，覆盖播报设置、音色工作台与语音识别的关键路径。
 * @updated 2026-12-28T12:40:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { routeLocalServerToVirtualOrigin } from '../../../test-helpers/browser-mount';
import type { ConfigInfo } from '@/api/types';

const browserPath = [
  process.env.ATELIER_TEST_CHROMIUM,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((path) => path && existsSync(path));

const initialConfig: ConfigInfo = {
  config: {
    gateway: 'http://127.0.0.1:3001',
    model: 'test-model',
    maxTurns: 25,
    timeoutMs: 60000,
    voiceTts: {
      engine: 'google-gemini',
      gatewayMode: 'plan',
      model: 'gemini-2.5-flash-preview-tts',
      voice: 'Kore',
      speed: 1,
      autoPlay: false,
      autoPlayMaxChars: 1500,
      codeBlockMode: 'skip',
      stripLinks: true,
    },
    voiceStt: { protocol: 'auto' },
  },
  capabilities: { commands: true },
  connection: { available: true, message: 'ok' },
  voiceTtsSecret: false,
  voiceSttSecret: false,
  voiceTtsProviders: [
    { id: 'google', name: 'Google', protocol: 'google-gemini', engine: 'google-gemini' },
  ],
  voiceSttProviders: [{ id: 'google-gemini', name: 'Google Gemini', protocol: 'google-gemini' }],
};

test(
  'voice settings split views preserve drafts, expire test results, save explicitly, and confirm deletion',
  { skip: !browserPath, timeout: 30_000 },
  async () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url));
    const compiled = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
          import React from 'react';
          import {createRoot} from 'react-dom/client';
          import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
          import {VoiceSettingsPanel} from '@features/inspector/settings/voice-settings-panel';
          import {initializeUiLanguage} from '@/i18n';
          const client = new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
          await initializeUiLanguage();
          createRoot(document.getElementById('app')).render(<QueryClientProvider client={client}><VoiceSettingsPanel/></QueryClientProvider>);
        `,
      },
      tsconfig: `${root}/tsconfig.json`,
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'empty' },
    });
    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);

    let current: ConfigInfo = structuredClone(initialConfig);
    const patches: Record<string, unknown>[] = [];
    let deletedPresets: string[] = [];
    const server = createServer((req, res) => {
      void (async () => {
        const path = req.url ?? '/';
        const sendJson = (value: unknown, status = 200) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(value));
        };
        if (path === '/bundle.js') {
          res.setHeader('Content-Type', 'text/javascript');
          res.end(bundle);
          return;
        }
        if (path === '/api/bootstrap') {
          sendJson({
            ...current,
            csrfToken: 'fixture',
            cursor: 0,
            projects: [],
            sessions: [],
            runs: [],
            artifacts: [],
          });
          return;
        }
        if (path === '/api/config' && req.method === 'GET') {
          sendJson(current);
          return;
        }
        if (path === '/api/config' && req.method === 'PATCH') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
          patches.push(body);
          current = {
            ...current,
            config: { ...current.config, ...body },
          };
          sendJson(current);
          return;
        }
        if (path === '/api/config/voice-tts-test') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString()) as {
            voiceTts?: { engine?: string; voice?: string };
          };
          sendJson({
            ok: true,
            engine: body.voiceTts?.engine ?? 'google-gemini',
            voice: body.voiceTts?.voice ?? 'Kore',
            latencyMs: 12,
          });
          return;
        }
        if (path === '/api/config/voice-tts-discover') {
          sendJson({
            ok: true,
            models: [{ id: 'auto' }],
            voices: [
              { id: 'alloy', name: 'alloy' },
              ...(deletedPresets.includes('剑来_06_阿良')
                ? []
                : [{ id: '剑来_06_阿良', name: '剑来_06_阿良', engine: 'indextts-2.5' }]),
            ],
            backends: { qwen3_tts: { online: true }, indextts: { online: true } },
          });
          return;
        }
        if (path === '/api/config/voice-tts-preset-delete') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = JSON.parse(Buffer.concat(chunks).toString()) as { name?: string };
          if (body.name) deletedPresets = [...deletedPresets, body.name];
          sendJson({ ok: true, presetName: body.name });
          return;
        }
        if (path === '/api/config/voice-stt-test') {
          sendJson({ ok: true, protocol: 'openai-whisper', latencyMs: 8 });
          return;
        }
        res.setHeader('Content-Type', 'text/html');
        res.end(
          '<!doctype html><html lang="zh"><head><meta charset="utf-8"></head><body><div id="app"></div><script type="module" src="/bundle.js"></script></body></html>',
        );
      })();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const browser = await chromium.launch({
      executablePath: browserPath,
      headless: true,
      args: ['--no-sandbox'],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.setDefaultTimeout(4000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const origin = await routeLocalServerToVirtualOrigin(page, address.port);
      await page.goto(origin);
      await page.getByRole('tab', { name: '播报设置' }).waitFor();
      await page.getByText('自动播报已关闭').waitFor();
      assert.equal(await page.getByRole('button', { name: '保存语音播报设置' }).count(), 0);

      const autoPlay = page.getByRole('switch', { name: '自动播报助手最终回复' });
      await autoPlay.click();
      await page.getByText('已修改 1 项').waitFor();
      await page.getByRole('tab', { name: '音色工作台' }).click();
      await page.getByText('剑来_06_阿良').waitFor();
      await page.getByRole('tab', { name: '播报设置' }).click();
      assert.equal(await autoPlay.isChecked(), true);
      await page.getByText('已修改 1 项').waitFor();
      await page.getByRole('button', { name: '恢复已保存' }).click();
      assert.equal(await autoPlay.isChecked(), false);
      assert.equal(await page.getByRole('button', { name: '保存语音播报设置' }).count(), 0);

      await page.getByRole('button', { name: '展开引擎配置' }).click();
      await page.getByRole('button', { name: '测试连接' }).click();
      await page.getByText(/连接正常：/).waitFor();
      await page.getByRole('textbox', { name: '风格 / 情感提示词（可选）' }).fill('沉稳');
      await page.getByText('配置已变更，结果可能已过期，请重新测试。', { exact: true }).waitFor();

      await page.getByRole('button', { name: '保存语音播报设置' }).click();
      await page.getByText('语音播报配置已保存。').waitFor();
      assert.equal(patches.length, 1);
      const savedTts = patches[0]?.voiceTts as { stylePrompt?: string; autoPlay?: boolean };
      assert.equal(savedTts.stylePrompt, '沉稳');
      assert.equal(savedTts.autoPlay, false);

      await page.getByRole('tab', { name: '语音识别' }).click();
      await page.getByRole('combobox', { name: '语音识别协议' }).click();
      await page.getByRole('option', { name: 'OpenAI 兼容（Whisper / Groq / 本地）' }).click();
      assert.equal(patches.length, 1);
      await page.getByText('已修改 1 项').waitFor();
      await page.getByRole('button', { name: '保存语音设置' }).click();
      await page.getByText('语音识别配置已保存。').waitFor();
      assert.equal(patches.length, 2);
      assert.equal(
        (patches[1]?.voiceStt as { protocol?: string } | undefined)?.protocol,
        'openai-whisper',
      );

      await page.getByRole('tab', { name: '播报设置' }).click();
      await autoPlay.click();
      await page.getByText('已修改 1 项').waitFor();
      await page.getByRole('tab', { name: '音色工作台' }).click();
      await page.getByRole('button', { name: '启用' }).first().click();
      await page.getByText('播报设置中有未保存的草稿').waitFor();
      await page.getByRole('button', { name: '继续切换' }).click();
      await page.getByText('已将聊天朗读音色切换为「剑来_06_阿良」（IndexTTS 2.5）').waitFor();
      assert.equal(patches.length, 3);
      assert.equal((patches[2]?.voiceTts as { voice?: string } | undefined)?.voice, '剑来_06_阿良');

      await page.getByRole('button', { name: '更多操作：剑来_06_阿良' }).click();
      await page.getByRole('menuitem', { name: '删除' }).click();
      await page.getByText('删除预设「剑来_06_阿良」？').waitFor();
      await page.getByRole('button', { name: '取消' }).click();
      await page.getByText('删除预设「剑来_06_阿良」？').waitFor({ state: 'detached' });

      await page.getByRole('button', { name: '更多操作：剑来_06_阿良' }).click();
      await page.getByRole('menuitem', { name: '删除' }).click();
      await page.getByRole('button', { name: '删除预设' }).click();
      await page.getByText('已删除预设「剑来_06_阿良」').waitFor();
      assert.deepEqual(deletedPresets, ['剑来_06_阿良']);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
