/**
 * @file 验证前端消息 Markdown 代码块复制按钮的桌面优先与浏览器剪贴板回退。
 * @implementation 通过 Playwright component project 分别验证桌面 RPC 优先写入与 RPC 失败时回退至 navigator.clipboard。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle } from '#e2e/drivers/component-bundle.js';
import { REPO_ROOT } from '#e2e/drivers/env.js';

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { Markdown } from '@/features/chat/markdown';

  window.navigatorCopies = [];
  window.rpcCopies = [];
  let rejectRpc = false;
  window.setRejectRpc = (value) => {
    rejectRpc = Boolean(value);
  };

  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text) => {
        window.navigatorCopies.push(text);
      },
    },
  });

  window.atelierRpc = {
    invoke: async (method, input) => {
      if (method === 'clipboard.writeText') {
        if (rejectRpc) throw new Error('Desktop RPC unavailable');
        window.rpcCopies.push(input.text);
        return undefined;
      }
      throw new Error('Unexpected RPC ' + method);
    },
  };

  const md = '说明文字\\n\\n\`\`\`ts\\nconst x = 1;\\nconsole.log(x);\\n\`\`\`\\n\\n行内 \`inline\`。';
  createRoot(document.getElementById('app')).render(
    React.createElement(TooltipProvider, null, React.createElement(Markdown, { text: md })),
  );
`;

test('code block copy button prefers desktop RPC and falls back to navigator.clipboard when rejected', async ({
  page,
}) => {
  const styles = readFileSync(path.join(REPO_ROOT, 'packages/markdown/dist/style.css'), 'utf8');
  await page.setViewportSize({ width: 1024, height: 768 });

  const mounted = await mountComponentBundle(page, {
    headHtml: `<style>${styles}</style>`,
    bodyHtml: '<div id="app"></div>',
    entryCode: ENTRY_CODE,
  });

  try {
    const copyButton = page.locator('[data-streamdown="code-block-copy-button"]');
    await copyButton.waitFor();
    expect(await copyButton.isEnabled()).toBe(true);

    // 1. Primary path: desktop RPC succeeds
    await copyButton.click();
    await page
      .locator('[data-streamdown="code-block"] output')
      .filter({ hasText: '已复制' })
      .waitFor();
    expect(await page.evaluate('window.rpcCopies')).toEqual(['const x = 1;\nconsole.log(x);\n']);
    expect(await page.evaluate('window.navigatorCopies')).toEqual([]);

    // Wait for copied timeout reset (2s) before retrying in fallback mode
    await page.locator('[data-streamdown="code-block"] output').waitFor({ state: 'detached' });

    // 2. Fallback path: desktop RPC rejects, falls back to navigator.clipboard
    await page.evaluate('window.setRejectRpc(true)');
    await copyButton.click();
    await page
      .locator('[data-streamdown="code-block"] output')
      .filter({ hasText: '已复制' })
      .waitFor();
    expect(await page.evaluate('window.navigatorCopies')).toEqual([
      'const x = 1;\nconsole.log(x);\n',
    ]);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
