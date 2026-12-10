/**
 * @file 基于 Storybook 构建产物与 Playwright Chromium 的 genui 真实浏览器交互与全组件渲染 E2E 测试。
 * @implementation 启动本地静态服务器挂载 dist/storybook，在真实 Chromium 中验证全部 20 个注册组件非空渲染无报错，以及 Tabs/Input/Textarea/Select/Switch/CheckboxGroup/Button 全部事件与 4 类动作回调端到端生效。
 * @updated 2026-12-10T06:28:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright-core';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const storybookDir = resolve(repoRoot, 'dist/storybook');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function resolveChromiumExecutable(): string | undefined {
  for (const candidate of [
    process.env.CHROMIUM_PATH,
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
  ]) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return undefined;
}

function startStaticServer(rootDir: string): Promise<{ server: Server; baseUrl: string }> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const rel = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '') || 'index.html';
      const target = resolve(rootDir, rel);
      if (!target.startsWith(rootDir) || !existsSync(target) || statSync(target).isDirectory()) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      res.setHeader('Content-Type', MIME_TYPES[extname(target)] ?? 'application/octet-stream');
      res.end(readFileSync(target));
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind static server'));
        return;
      }
      resolvePromise({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

let server: Server;
let baseUrl = '';
let browser: Browser;

before(async () => {
  assert.ok(
    existsSync(join(storybookDir, 'index.json')),
    'dist/storybook not found. Run `npm run build-storybook` first.',
  );
  const started = await startStaticServer(storybookDir);
  server = started.server;
  baseUrl = started.baseUrl;

  const executablePath = resolveChromiumExecutable();
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
});

after(async () => {
  await browser?.close();
  await new Promise<void>((resolveClose) => server?.close(() => resolveClose()));
});

test('all 20 GenUI component Storybook stories render non-empty surface with zero runtime errors', async () => {
  const indexJson = JSON.parse(readFileSync(join(storybookDir, 'index.json'), 'utf8')) as {
    entries: Record<string, { id: string; name: string; type: string }>;
  };
  const componentStories = Object.values(indexJson.entries).filter(
    (entry) => entry.type === 'story' && entry.id.endsWith('-component'),
  );
  assert.equal(
    componentStories.length,
    20,
    `Expected 20 individual component stories, got ${componentStories.length}`,
  );

  const page = await browser.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    for (const story of componentStories) {
      await page.goto(`${baseUrl}/iframe.html?id=${story.id}&viewMode=story`, {
        waitUntil: 'networkidle',
      });
      const surface = page.locator('.genui-surface');
      await surface.waitFor({ state: 'visible', timeout: 5000 });
      const box = await surface.boundingBox();
      assert.ok(
        box && box.height > 8 && box.width > 50,
        `Story ${story.id} rendered collapsed/empty .genui-surface: ${JSON.stringify(box)}`,
      );
      const errorFrameCount = await page.locator('.genui-frame.is-error').count();
      assert.equal(errorFrameCount, 0, `Story ${story.id} rendered error fallback`);
    }
    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
  } finally {
    await page.close();
  }
});

test('all interactive GenUI components fire real DOM events and propagate state + actions end-to-end', async () => {
  const page = await browser.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    await page.goto(
      `${baseUrl}/iframe.html?id=chat-genui-catalog--interactive-form-and-events&viewMode=story`,
      { waitUntil: 'networkidle' },
    );

    // 1. Input
    const input = page.getByLabel('保存目录');
    await input.fill('~/Downloads/ai-books');

    // 2. Textarea
    const textarea = page.getByLabel('下载备注');
    await textarea.fill('全量下载 EPUB');

    // 3. Select (Radix)
    await page.getByLabel('首选格式').click();
    await page.getByRole('option', { name: 'PDF' }).click();

    // 4. Switch
    await page.getByLabel('完成后通知').click();

    // 5. CheckboxGroup
    await page.getByLabel('AI Agents in Action').check();

    // 6. Button (uses nested props.on.click -> hoisted & normalized to on.press -> send_reply)
    await page.getByRole('button', { name: '下载勾选书籍' }).click();

    const log = page.getByTestId('genui-story-action-log');
    const sendReplyItem = log.locator('[data-action-kind="send_reply"]').first();
    await sendReplyItem.waitFor({ state: 'visible', timeout: 5000 });
    const replyText = (await sendReplyItem.textContent()) ?? '';

    assert.ok(replyText.includes('开始下载勾选书籍'), `Missing reply message: ${replyText}`);
    assert.ok(replyText.includes('~/Downloads/ai-books'), `Input state not captured: ${replyText}`);
    assert.ok(replyText.includes('全量下载 EPUB'), `Textarea state not captured: ${replyText}`);
    assert.ok(replyText.includes('"format": "pdf"'), `Select state not captured: ${replyText}`);
    assert.ok(replyText.includes('"notify": true'), `Switch state not captured: ${replyText}`);
    assert.ok(
      replyText.includes('"book-1"') && replyText.includes('"book-2"'),
      `CheckboxGroup state not captured: ${replyText}`,
    );
    assert.ok(
      replyText.includes('"inputChanged": true'),
      `Input on.change not fired: ${replyText}`,
    );
    assert.ok(
      replyText.includes('"textareaChanged": true'),
      `Textarea on.change not fired: ${replyText}`,
    );
    assert.ok(
      replyText.includes('"selectChanged": true'),
      `Select on.change not fired: ${replyText}`,
    );
    assert.ok(
      replyText.includes('"switchChanged": true'),
      `Switch on.change not fired: ${replyText}`,
    );
    assert.ok(
      replyText.includes('"checkboxChanged": true'),
      `CheckboxGroup on.change not fired: ${replyText}`,
    );

    // 7. Tabs click + visible panel switch + Button open_url
    await page.getByRole('tab', { name: '动作验证' }).click();
    await page.getByText('已切换到动作验证页签').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: '打开官网' }).click();
    const openUrlItem = log.locator('[data-action-kind="open_url"]').first();
    await openUrlItem.waitFor({ state: 'visible', timeout: 5000 });
    assert.ok(((await openUrlItem.textContent()) ?? '').includes('https://json-render.dev'));

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
  } finally {
    await page.close();
  }
});

test('Button story triggers all 4 whitelisted actions (send_reply, copy_text, open_url, open_file)', async () => {
  const page = await browser.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    await page.goto(
      `${baseUrl}/iframe.html?id=chat-genui-catalog--button-component&viewMode=story`,
      { waitUntil: 'networkidle' },
    );
    const log = page.getByTestId('genui-story-action-log');

    await page.getByRole('button', { name: '回传确认' }).click();
    await log.locator('[data-action-kind="send_reply"]').first().waitFor({ state: 'visible' });

    await page.getByRole('button', { name: '打开文档' }).click();
    await log.locator('[data-action-kind="open_url"]').first().waitFor({ state: 'visible' });

    await page.getByRole('button', { name: '打开文件' }).click();
    await log.locator('[data-action-kind="open_file"]').first().waitFor({ state: 'visible' });

    await page.getByRole('button', { name: '复制命令' }).click();
    await page.locator('.genui-toast').waitFor({ state: 'visible', timeout: 5000 });

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
  } finally {
    await page.close();
  }
});
