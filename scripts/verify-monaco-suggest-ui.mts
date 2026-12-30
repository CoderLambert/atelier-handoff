/**
 * @file 无头 Chromium 实 DOM 校验 Monaco 补全详情弹窗（Suggest Details）的自动换行、零横向裁切与 4px 细圆角滚动条。
 * @implementation 直接加载仓库内真实 Monaco suggest.css、scrollbars.css 与 monaco-suggest-widget.css，构造含长行 Example 的补全卡片 DOM 并校验 computedStyle 与几何尺寸，任何回归立即非零退出。
 * @updated 2026-12-30T04:03:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const repoRoot = resolve(import.meta.dirname, '..');
const monacoSuggestCss = readFileSync(
  resolve(
    repoRoot,
    'node_modules/monaco-editor/esm/vs/editor/contrib/suggest/browser/media/suggest.css',
  ),
  'utf8',
);
const globalScrollbarsCss = readFileSync(
  resolve(repoRoot, 'frontend/src/styles/scrollbars.css'),
  'utf8',
);
const atelierSuggestCss = readFileSync(
  resolve(repoRoot, 'frontend/src/components/code/monaco-suggest-widget.css'),
  'utf8',
);

const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <style>
    :root {
      --ui-background: #fbfcf9;
      --ui-foreground: #1f2922;
      --ui-muted: #eef1ea;
      --ui-muted-foreground: #5f6c62;
      --ui-border: #d5dcd0;
      --ui-primary: #2f6f4e;
      --text-xs: 0.75rem;
      --font-sans: ui-sans-serif, system-ui, sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    body { margin: 24px; background: var(--ui-background); font-family: var(--font-sans); }
  </style>
  <style>${globalScrollbarsCss}</style>
  <style>${monacoSuggestCss}</style>
  <style>${atelierSuggestCss}</style>
</head>
<body>
  <div class="monaco-editor" style="position: relative; width: 960px; height: 480px;">
    <div class="suggest-details-container" style="position: relative; width: 320px;">
      <div class="suggest-details visible" style="width: 320px; max-height: 360px; background: var(--ui-background);">
        <div class="monaco-scrollable-element" style="position: relative; overflow: hidden;">
          <div class="body">
            <div class="header">
              <span class="type">React useMemo Hook</span>
              <span class="close"></span>
            </div>
            <div class="docs markdown-docs">
              <p><strong>React Hooks</strong> · React &amp; TypeScript Snippets · <code>usememo</code> / <code>usm</code></p>
              <p><strong>Example</strong></p>
              <div class="code">
                <div id="example-tokenized" class="monaco-tokenized-source"><span>const visibleItems = useMemo(() =&gt; items.filter((item) =&gt; item.enabled &amp;&amp; item.label.includes(query)), [items, query]);</span></div>
              </div>
              <p><a href="https://react.dev/reference/react/useMemo">Docs: https://react.dev/reference/react/useMemo</a></p>
            </div>
          </div>
          <div class="scrollbar vertical" style="position: absolute; top: 0; right: 0; width: 10px; height: 100%;">
            <div id="v-slider" class="slider" style="position: absolute; top: 10px; left: 0; width: 10px; height: 60px;"></div>
          </div>
          <div class="scrollbar horizontal" style="position: absolute; bottom: 0; left: 0; width: 100%; height: 10px;">
            <div id="h-slider" class="slider" style="position: absolute; top: 0; left: 10px; width: 60px; height: 10px;"></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

const executablePath = [
  process.env.CHROME_PATH,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].find((candidate): candidate is string => Boolean(candidate && existsSync(candidate)));

const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.setContent(html, { waitUntil: 'load' });
  const metrics = await page.evaluate(() => {
    const example = document.getElementById('example-tokenized');
    const codeBox = example?.parentElement;
    const vSlider = document.getElementById('v-slider');
    const hSlider = document.getElementById('h-slider');
    if (!example || !codeBox || !vSlider || !hSlider) {
      throw new Error('Missing expected Monaco suggest details DOM fixture elements.');
    }
    return {
      whiteSpace: getComputedStyle(example).whiteSpace,
      codeOverflowPx: codeBox.scrollWidth - codeBox.clientWidth,
      exampleHeight: example.getBoundingClientRect().height,
      vSliderWidth: vSlider.getBoundingClientRect().width,
      vSliderRadius: getComputedStyle(vSlider).borderRadius,
      hSliderHeight: hSlider.getBoundingClientRect().height,
      hSliderRadius: getComputedStyle(hSlider).borderRadius,
    };
  });

  assert.equal(metrics.whiteSpace, 'pre-wrap', 'tokenized example must use white-space: pre-wrap');
  assert.ok(
    metrics.codeOverflowPx <= 1,
    `expected zero horizontal clipping, got overflow=${metrics.codeOverflowPx}px`,
  );
  assert.ok(metrics.exampleHeight > 28, 'long single-line example should wrap onto multiple lines');
  assert.ok(
    metrics.vSliderWidth <= 4.5,
    `expected 4px vertical slider, got ${metrics.vSliderWidth}px`,
  );
  assert.equal(metrics.vSliderRadius, '999px', 'vertical slider must be rounded pill');
  assert.ok(
    metrics.hSliderHeight <= 4.5,
    `expected 4px horizontal slider, got ${metrics.hSliderHeight}px`,
  );
  assert.equal(metrics.hSliderRadius, '999px', 'horizontal slider must be rounded pill');

  console.log('Monaco suggest UI real-DOM check passed:', JSON.stringify(metrics));
} finally {
  await browser.close();
}
