/**
 * @file 验证语音设置页的标签页隔离、草稿保存/恢复、结果过期、显式保存与预设删除对话框交互。
 * @implementation 通过 Playwright component project 与回环语音配置替身渲染 VoiceSettingsPanel，覆盖播报设置、音色工作台与语音识别的关键路径。
 * @updated 2026-12-30T23:59:00+08:00
 */
import type { ConfigInfo } from '@/api/types';
import { expect, test } from '#e2e/component-fixtures.js';
import {
  mountComponentBundle,
  readJsonBody,
  sendJsonResponse,
} from '#e2e/drivers/component-bundle.js';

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

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { VoiceSettingsPanel } from '@features/inspector/settings/voice-settings-panel';
  import { initializeUiLanguage } from '@/i18n';
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await initializeUiLanguage();
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <VoiceSettingsPanel />
      </TooltipProvider>
    </QueryClientProvider>,
  );
`;

test('voice settings split views preserve drafts, expire test results, save explicitly, and confirm deletion', async ({
  page,
}) => {
  let current: ConfigInfo = structuredClone(initialConfig);
  const patches: Record<string, unknown>[] = [];
  let deletedPresets: string[] = [];

  await page.setViewportSize({ width: 1440, height: 900 });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh',
    entryCode: ENTRY_CODE,
    onRequest: async (req, res, url) => {
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, {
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
      if (url.pathname === '/api/config' && req.method === 'GET') {
        sendJsonResponse(res, 200, current);
        return;
      }
      if (url.pathname === '/api/config' && req.method === 'PATCH') {
        const body = await readJsonBody(req);
        patches.push(body);
        current = {
          ...current,
          config: { ...current.config, ...body },
        };
        sendJsonResponse(res, 200, current);
        return;
      }
      if (url.pathname === '/api/config/voice-tts-test') {
        const body = (await readJsonBody(req)) as {
          voiceTts?: { engine?: string; voice?: string };
        };
        sendJsonResponse(res, 200, {
          ok: true,
          engine: body.voiceTts?.engine ?? 'google-gemini',
          voice: body.voiceTts?.voice ?? 'Kore',
          latencyMs: 12,
        });
        return;
      }
      if (url.pathname === '/api/config/voice-tts-discover') {
        sendJsonResponse(res, 200, {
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
      if (url.pathname === '/api/config/voice-tts-preset-delete') {
        const body = (await readJsonBody(req)) as { name?: string };
        if (body.name) deletedPresets = [...deletedPresets, body.name];
        sendJsonResponse(res, 200, { ok: true, presetName: body.name });
        return;
      }
      if (url.pathname === '/api/config/voice-stt-test') {
        sendJsonResponse(res, 200, { ok: true, protocol: 'openai-whisper', latencyMs: 8 });
        return;
      }
      sendJsonResponse(res, 404, {});
    },
  });

  try {
    await page.getByRole('tab', { name: '播报设置' }).waitFor();
    await page.getByText('自动播报已关闭').waitFor();
    expect(await page.getByRole('button', { name: '保存语音播报设置' }).count()).toBe(0);

    const autoPlay = page.getByRole('switch', { name: '自动播报助手最终回复' });
    await autoPlay.click();
    await page.getByText('已修改 1 项').waitFor();
    await page.getByRole('tab', { name: '音色工作台' }).click();
    await page.getByText('剑来_06_阿良').waitFor();
    await page.getByRole('tab', { name: '播报设置' }).click();
    expect(await autoPlay.isChecked()).toBe(true);
    await page.getByText('已修改 1 项').waitFor();
    await page.getByRole('button', { name: '恢复已保存' }).click();
    expect(await autoPlay.isChecked()).toBe(false);
    expect(await page.getByRole('button', { name: '保存语音播报设置' }).count()).toBe(0);

    await page.getByRole('button', { name: '展开引擎配置' }).click();
    await page.getByRole('button', { name: '测试连接' }).click();
    await page.getByText(/连接正常：/).waitFor();
    await page.getByRole('textbox', { name: '风格 / 情感提示词（可选）' }).fill('沉稳');
    await page.getByText('配置已变更，结果可能已过期，请重新测试。', { exact: true }).waitFor();

    await page.getByRole('button', { name: '保存语音播报设置' }).click();
    await page.getByText('语音播报配置已保存。').waitFor();
    expect(patches.length).toBe(1);
    const savedTts = patches[0]?.voiceTts as { stylePrompt?: string; autoPlay?: boolean };
    expect(savedTts.stylePrompt).toBe('沉稳');
    expect(savedTts.autoPlay).toBe(false);

    await page.getByRole('tab', { name: '语音识别' }).click();
    await page.getByRole('combobox', { name: '语音识别协议' }).click();
    await page.getByRole('option', { name: 'OpenAI 兼容（Whisper / Groq / 本地）' }).click();
    expect(patches.length).toBe(1);
    await page.getByText('已修改 1 项').waitFor();
    await page.getByRole('button', { name: '保存语音设置' }).click();
    await page.getByText('语音识别配置已保存。').waitFor();
    expect(patches.length).toBe(2);
    expect((patches[1]?.voiceStt as { protocol?: string } | undefined)?.protocol).toBe(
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
    expect(patches.length).toBe(3);
    expect((patches[2]?.voiceTts as { voice?: string } | undefined)?.voice).toBe('剑来_06_阿良');

    await page.getByRole('button', { name: '更多操作：剑来_06_阿良' }).click();
    await page.getByRole('menuitem', { name: '删除' }).click();
    await page.getByText('删除预设「剑来_06_阿良」？').waitFor();
    await page.getByRole('button', { name: '取消' }).click();
    await page.getByText('删除预设「剑来_06_阿良」？').waitFor({ state: 'detached' });

    await page.getByRole('button', { name: '更多操作：剑来_06_阿良' }).click();
    await page.getByRole('menuitem', { name: '删除' }).click();
    await page.getByRole('button', { name: '删除预设' }).click();
    await page.getByText('已删除预设「剑来_06_阿良」').waitFor();
    expect(deletedPresets).toEqual(['剑来_06_阿良']);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
