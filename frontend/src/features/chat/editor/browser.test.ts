/**
 * @file 验证会话输入内核在 Chromium 中的光标、粘贴和输入法行为。
 * @implementation 挂载真实 React 和 Lexical，验证多行引用、同任务发送读取、Chromium 输入法及规划命令的高亮范围和样式。
 * @updated 2026-12-26T03:18:00-06:00
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import type { ComposerEditorHandle, ComposerEditorSnapshot } from './types';

const browserPath = [
  process.env.ATELIER_TEST_CHROMIUM,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].find((path) => path && existsSync(path));

declare global {
  interface Window {
    composerFixture: {
      editor: ComposerEditorHandle;
      changes: ComposerEditorSnapshot[];
      renders: number;
      submits: number;
      submittedText: string;
      composition: boolean;
    };
  }
}

test(
  'keeps editor focus, clipboard plaintext, reference undo, and IME outside the React render loop',
  { skip: !browserPath },
  async () => {
    const bundle = await build({
      stdin: {
        contents: `
        import React, { useRef, useLayoutEffect, StrictMode } from 'react';
        import { createRoot } from 'react-dom/client';
        import { ComposerEditor } from './frontend/src/features/chat/editor';
        import { planCommandSpan } from './frontend/src/features/chat/commands/model';
        const state = window.composerFixture = { changes: [], renders: 0, submits: 0, composition: false };
        function Fixture() {
          const ref = useRef(null);
          state.renders++;
          useLayoutEffect(() => { state.editor = ref.current }, []);
          return <ComposerEditor ref={ref} aria-label="message" initialText="/skill" maxLength={40}
            className="composer-editor" highlightRange={planCommandSpan} style={{ whiteSpace: 'pre-wrap' }}
            onChange={snapshot => state.changes.push(snapshot)}
            onCompositionStart={() => { state.composition = true }}
            onCompositionEnd={() => { state.composition = false }}
            onKeyDownCapture={event => {
              if (event.key !== 'Enter' || event.shiftKey || state.composition || event.nativeEvent.isComposing) return;
              state.submits++;
              state.submittedText = state.editor.getSnapshot().text;
              event.preventDefault();
            }} />;
        }
        createRoot(document.getElementById('root')).render(<StrictMode><Fixture /></StrictMode>);
      `,
        resolveDir: process.cwd(),
        loader: 'tsx',
      },
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'iife',
      tsconfig: 'frontend/tsconfig.json',
    });
    const script = bundle.outputFiles[0]?.text;
    assert.ok(script);
    const browser = await chromium.launch({ executablePath: browserPath, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      await page.setContent('<!doctype html><button>outside</button><div id="root"></div>');
      await page.addStyleTag({
        content: readFileSync(new URL('../chat.css', import.meta.url), 'utf8').replace(
          /@import\s+['"](\.\/[^'"]+)['"]\s*;/g,
          (_m, rel: string) => readFileSync(new URL(`../${rel.slice(2)}`, import.meta.url), 'utf8'),
        ),
      });
      await page.addStyleTag({
        content: ':root { --ui-primary: #496a3b; --ui-foreground: #222; }',
      });
      await page.addScriptTag({ content: script });
      const editor = page.getByRole('textbox', { name: 'message' });
      await editor.waitFor();
      const initialRenders = await page.evaluate(() => window.composerFixture.renders);
      await page.evaluate(() => {
        const { editor } = window.composerFixture;
        editor.focus(true);
        editor.replaceSpan(0, 6, '/skill ', { kind: 'skill', text: '/skill', id: 's', version: 2 });
      });
      assert.equal(await editor.locator('[data-reference-kind=skill]').textContent(), '/skill');
      assert.equal(
        await page.evaluate(() => document.activeElement?.getAttribute('role')),
        'textbox',
      );
      await page.keyboard.type('arg');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Shift+Enter');
      assert.deepEqual(
        await page.evaluate(() => {
          const state = window.composerFixture;
          return [state.editor.getSnapshot().text, state.submits, state.renders];
        }),
        ['/skill arg\n', 1, initialRenders],
      );

      await editor.evaluate((root) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', '中\r\n文');
        clipboardData.setData('text/html', '<b>WRONG</b>');
        root.dispatchEvent(
          new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
        );
      });
      await page.waitForFunction(
        () => window.composerFixture.editor.getSnapshot().text === '/skill arg\n中\n文',
      );
      assert.equal(await editor.locator('b').count(), 0);
      const clipboard = await editor.evaluate((root) => {
        const { editor } = window.composerFixture;
        const text = editor.getSnapshot().text;
        editor.setText(text, { start: 0, end: text.length });
        const clipboardData = new DataTransfer();
        root.dispatchEvent(
          new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }),
        );
        return [clipboardData.getData('text/plain'), clipboardData.getData('text/html')];
      });
      assert.deepEqual(clipboard, ['/skill arg\n中\n文', '']);

      await page.evaluate(() => {
        const { editor } = window.composerFixture;
        editor.setText('/skill ', { start: 6, end: 6 }, [
          { kind: 'skill', text: '/skill', start: 0, end: 6 },
        ]);
      });
      await page.keyboard.press('Backspace');
      await page.waitForFunction(() => window.composerFixture.editor.getSnapshot().text === ' ');
      await page.keyboard.press('Control+z');
      await page.waitForFunction(() => window.composerFixture.editor.getReferences().length === 1);

      await page.evaluate(() => {
        const { editor } = window.composerFixture;
        editor.setText('');
        editor.focus(true);
      });
      const cdp = await page.context().newCDPSession(page);
      const beforeIme = await page.evaluate(() => window.composerFixture.changes.length);
      await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
      assert.equal(await page.evaluate(() => window.composerFixture.composition), true);
      assert.equal(await page.evaluate(() => window.composerFixture.changes.length), beforeIme);
      await cdp.send('Input.insertText', { text: '你' });
      await page.waitForFunction(() => window.composerFixture.editor.getSnapshot().text === '你');
      assert.equal(await page.evaluate(() => window.composerFixture.composition), false);
      assert.equal(await page.evaluate(() => window.composerFixture.changes.length), beforeIme + 1);

      const quote = '> foo\n> bar';
      await page.evaluate((quote) => {
        const { editor } = window.composerFixture;
        editor.setText('a');
        editor.replaceSpan(1, 1, quote + 'z', { kind: 'quote', text: quote, id: 'quote' });
      }, quote);
      const quoteChip = editor.locator('[data-reference-kind=quote]');
      assert.equal(await quoteChip.textContent(), quote);
      // Blink may report a separate zero-width rectangle for the line break itself.
      assert.equal(
        await quoteChip.evaluate((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
        }),
        2,
      );
      const copiedQuote = await editor.evaluate((root, quote) => {
        const { editor } = window.composerFixture;
        editor.setText('a' + quote + 'z', { start: 1, end: quote.length + 1 });
        const clipboardData = new DataTransfer();
        root.dispatchEvent(
          new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }),
        );
        editor.setText('a' + quote + 'z', { start: quote.length + 1, end: quote.length + 1 });
        return clipboardData.getData('text/plain');
      }, quote);
      assert.equal(copiedQuote, quote);
      await page.keyboard.press('Backspace');
      await page.waitForFunction(
        () => window.composerFixture.editor.getSnapshot().text === 'az',
        undefined,
        { timeout: 2000 },
      );
      await page.keyboard.press('Control+z');
      await page.waitForFunction(
        () => window.composerFixture.editor.getReferences()[0]?.kind === 'quote',
      );
      await page.evaluate(() => {
        const { editor } = window.composerFixture;
        const persisted = structuredClone({
          text: editor.getSnapshot().text,
          references: editor.getReferences(),
        });
        editor.setText('');
        editor.setText(persisted.text, undefined, persisted.references);
      });
      assert.equal(await editor.locator('[data-reference-kind=quote]').textContent(), quote);

      const highlighted = () =>
        editor.evaluate((root) =>
          Array.from(CSS.highlights.get('atelier-composer-command')?.values() ?? [], (range) =>
            range instanceof Range && root.contains(range.commonAncestorContainer)
              ? range.toString()
              : '',
          ).filter(Boolean),
        );
      await editor.fill('');
      await editor.pressSequentially('/pla');
      assert.deepEqual(await highlighted(), []);
      await editor.pressSequentially('n');
      assert.equal(await editor.innerText(), '/plan');
      assert.deepEqual(await highlighted(), ['/plan']);
      const commandStyle = await editor.evaluate((root) => {
        const highlight = getComputedStyle(root, '::highlight(atelier-composer-command)');
        return {
          color: highlight.color,
          background: highlight.backgroundColor,
          decoration: highlight.textDecorationLine,
        };
      });
      assert.match(commandStyle.color, /^color\(srgb /u);
      assert.equal(commandStyle.background, 'rgba(0, 0, 0, 0)');
      assert.equal(commandStyle.decoration, 'underline');
      await editor.press('ArrowLeft');
      await page.waitForFunction(
        () => {
          const { text, start, end } = window.composerFixture.editor.getSnapshot();
          return text === '/plan' && start === 4 && end === 4;
        },
        undefined,
        { timeout: 2000 },
      );
      await editor.press('ArrowRight');
      await editor.pressSequentially('s');
      assert.deepEqual(await highlighted(), []);
      await editor.press('Backspace');
      assert.deepEqual(await highlighted(), ['/plan']);
      await editor.pressSequentially(' off');
      assert.deepEqual(await highlighted(), ['/plan']);
      await editor.press('Enter');
      assert.equal(await page.evaluate(() => window.composerFixture.submittedText), '/plan off');
      await page.evaluate(() => window.composerFixture.editor.setText('/plan '));
      assert.deepEqual(await highlighted(), ['/plan']);
      const beforeGoal = await page.evaluate(() => window.composerFixture.changes.length);
      await cdp.send('Input.imeSetComposition', {
        text: 'renwu',
        selectionStart: 5,
        selectionEnd: 5,
      });
      assert.equal(await page.evaluate(() => window.composerFixture.changes.length), beforeGoal);
      assert.deepEqual(await highlighted(), ['/plan']);
      await cdp.send('Input.insertText', { text: '任务' });
      await page.waitForFunction(
        () => window.composerFixture.editor.getSnapshot().text === '/plan 任务',
      );
      assert.deepEqual(await highlighted(), ['/plan']);
      assert.deepEqual(
        await page.evaluate(() => window.composerFixture.editor.getReferences()),
        [],
      );
      await editor.press('Enter');
      assert.equal(await page.evaluate(() => window.composerFixture.submittedText), '/plan 任务');
      await page.evaluate(() => window.composerFixture.editor.setText(' \n/plan 换行'));
      assert.deepEqual(await highlighted(), ['/plan']);
      await page.evaluate(() => window.composerFixture.editor.setText('draft mentions /plan'));
      assert.deepEqual(await highlighted(), []);
      const captureFlush = await editor.evaluate((root) => {
        const { editor } = window.composerFixture;
        editor.setText('before');
        editor.focus(true);
        document.execCommand('insertText', false, '!');
        const beforeKey = editor.getSnapshot().text;
        root.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
        return [beforeKey, window.composerFixture.submittedText];
      });
      assert.deepEqual(captureFlush, ['before', 'before!']);

      const prefix = 'a'.repeat(38);
      await page.evaluate(
        (prefix) => window.composerFixture.editor.setText(prefix + 'z', { start: 38, end: 38 }),
        prefix,
      );
      await cdp.send('Input.imeSetComposition', {
        text: 'nihao',
        selectionStart: 5,
        selectionEnd: 5,
      });
      await cdp.send('Input.insertText', { text: '你好' });
      await page.waitForFunction(
        (prefix) => window.composerFixture.editor.getSnapshot().text === prefix + '你z',
        prefix,
        { timeout: 2000 },
      );
      await page.keyboard.type('x');
      await page.keyboard.press('Shift+Enter');
      assert.equal(
        await page.evaluate(() => window.composerFixture.editor.getSnapshot().text),
        prefix + '你z',
      );

      await page.getByRole('button', { name: 'outside' }).click();
      await page.evaluate(() => window.composerFixture.editor.setText('external'));
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'outside');
    } finally {
      await browser.close();
    }
  },
);
