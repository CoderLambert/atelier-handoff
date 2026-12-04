/**
 * @file 验证前端消息 Markdown 代码块复制按钮与桌面剪贴板回退。
 * @implementation 在隔离 Chromium 中分别验证 navigator.clipboard 正常写入与被拒时回退至桌面 RPC 剪贴板写入。
 * @updated 2026-12-04T23:46:00+08:00
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const browserPath = [
  process.env.ATELIER_TEST_CHROMIUM,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].find((path) => path && existsSync(path));

test(
  'code block copy button writes via navigator.clipboard and falls back to desktop RPC when rejected',
  { skip: !browserPath, timeout: 60000 },
  async () => {
    const root = fileURLToPath(new URL('../../../..', import.meta.url));
    const compiled = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
          import React from 'react';
          import { createRoot } from 'react-dom/client';
          import { Markdown } from '@/features/chat/markdown';

          window.navigatorCopies = [];
          window.rpcCopies = [];
          let rejectNavigator = false;
          window.setRejectNavigator = (value) => {
            rejectNavigator = Boolean(value);
          };

          Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {
              writeText: async (text) => {
                if (rejectNavigator) throw new Error('Clipboard permission denied');
                window.navigatorCopies.push(text);
              },
            },
          });

          window.atelierRpc = {
            invoke: async (method, input) => {
              if (method === 'clipboard.writeText') {
                window.rpcCopies.push(input.text);
                return undefined;
              }
              throw new Error('Unexpected RPC ' + method);
            },
          };

          const md = '说明文字\\n\\n\`\`\`ts\\nconst x = 1;\\nconsole.log(x);\\n\`\`\`\\n\\n行内 \`inline\`。';
          const container = document.getElementById('app');
          createRoot(container).render(React.createElement(Markdown, { text: md }));
        `,
      },
      tsconfig: `${root}/tsconfig.json`,
      alias: {
        '@atelier/markdown': `${root}/../packages/markdown/src/index.tsx`,
        '@atelier/markdown/style.css': `${root}/../packages/markdown/src/style.css`,
      },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'empty' },
    });

    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);
    const styles = readFileSync(`${root}/../packages/markdown/dist/style.css`, 'utf8');
    const server = createServer((req, res) => {
      if (req.url === '/bundle.js') {
        res.setHeader('Content-Type', 'text/javascript');
        return void res.end(bundle);
      }
      res.setHeader('Content-Type', 'text/html');
      return void res.end(
        `<!doctype html><html><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="app"></div><script type="module" src="/bundle.js"></script></body></html>`,
      );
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
      const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
      await page.goto(`http://127.0.0.1:${address.port}`);
      const copyButton = page.locator('[data-streamdown="code-block-copy-button"]');
      await copyButton.waitFor();
      assert.equal(await copyButton.isEnabled(), true);

      // 1. Primary path: navigator.clipboard succeeds
      await copyButton.click();
      await page
        .locator('[data-streamdown="code-block"] output')
        .filter({ hasText: '已复制' })
        .waitFor();
      assert.deepEqual(await page.evaluate('window.navigatorCopies'), [
        'const x = 1;\nconsole.log(x);\n',
      ]);
      assert.deepEqual(await page.evaluate('window.rpcCopies'), []);

      // Wait for copied timeout reset (2s) before retrying in fallback mode
      await page.locator('[data-streamdown="code-block"] output').waitFor({ state: 'detached' });

      // 2. Fallback path: navigator.clipboard rejects (e.g., Wayland/Electron), falls back to desktop RPC
      await page.evaluate('window.setRejectNavigator(true)');
      await copyButton.click();
      await page
        .locator('[data-streamdown="code-block"] output')
        .filter({ hasText: '已复制' })
        .waitFor();
      assert.deepEqual(await page.evaluate('window.rpcCopies'), [
        'const x = 1;\nconsole.log(x);\n',
      ]);
    } finally {
      await browser.close();
      server.close();
    }
  },
);
