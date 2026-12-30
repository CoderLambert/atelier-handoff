/**
 * @file 验证会话输入内核在 Chromium 中的光标、粘贴和输入法行为。
 * @implementation 通过 Playwright component project 挂载真实 React 和 Lexical，验证多行引用、同任务发送读取、Chromium 输入法及规划命令的高亮范围和样式。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ComposerEditorHandle, ComposerEditorSnapshot } from '../types';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, mountComponentBundle } from '#e2e/drivers/component-bundle.js';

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

const ENTRY_CODE = `
  import React, { useRef, useLayoutEffect, StrictMode } from 'react';
  import { createRoot } from 'react-dom/client';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { ComposerEditor } from '@features/chat/editor';
  import { planCommandSpan } from '@features/chat/commands/model';

  const state = (window.composerFixture = {
    changes: [],
    renders: 0,
    submits: 0,
    submittedText: '',
    composition: false,
  });

  function Fixture() {
    const ref = useRef(null);
    state.renders++;
    useLayoutEffect(() => {
      state.editor = ref.current;
    }, []);
    return (
      <ComposerEditor
        ref={ref}
        aria-label="message"
        initialText="/skill"
        maxLength={40}
        className="composer-editor"
        highlightRange={planCommandSpan}
        style={{ whiteSpace: 'pre-wrap' }}
        onChange={(snapshot) => state.changes.push(snapshot)}
        onCompositionStart={() => {
          state.composition = true;
        }}
        onCompositionEnd={() => {
          state.composition = false;
        }}
        onKeyDownCapture={(event) => {
          if (
            event.key !== 'Enter' ||
            event.shiftKey ||
            state.composition ||
            event.nativeEvent.isComposing
          ) {
            return;
          }
          state.submits++;
          state.submittedText = state.editor.getSnapshot().text;
          event.preventDefault();
        }}
      />
    );
  }

  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <TooltipProvider>
        <Fixture />
      </TooltipProvider>
    </StrictMode>,
  );
`;

test('keeps editor focus, clipboard plaintext, reference undo, and IME outside the React render loop', async ({
  page,
}) => {
  const chatCssDir = path.join(FRONTEND_ROOT, 'src/features/chat');
  const chatCss = readFileSync(path.join(chatCssDir, 'chat.css'), 'utf8').replace(
    /@import\s+['"](\.\/[^'"]+)['"]\s*;/g,
    (_m, rel: string) => readFileSync(path.join(chatCssDir, rel.slice(2)), 'utf8'),
  );

  const mounted = await mountComponentBundle(page, {
    serveHttp: false,
    format: 'iife',
    headHtml: `<style>${chatCss}\n:root { --ui-primary: #496a3b; --ui-foreground: #222; }</style>`,
    bodyHtml: '<button>outside</button><div id="root"></div>',
    entryCode: ENTRY_CODE,
  });

  try {
    const editor = page.getByRole('textbox', { name: 'message' });
    await editor.waitFor();
    const initialRenders = await page.evaluate(() => window.composerFixture.renders);
    await page.evaluate(() => {
      const { editor: handle } = window.composerFixture;
      handle.focus(true);
      handle.replaceSpan(0, 6, '/skill ', { kind: 'skill', text: '/skill', id: 's', version: 2 });
    });
    expect(await editor.locator('[data-reference-kind=skill]').textContent()).toBe('/skill');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('textbox');

    await page.keyboard.type('arg');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Enter');
    expect(
      await page.evaluate(() => {
        const state = window.composerFixture;
        return [state.editor.getSnapshot().text, state.submits, state.renders];
      }),
    ).toEqual(['/skill arg\n', 1, initialRenders]);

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
    expect(await editor.locator('b').count()).toBe(0);

    const clipboard = await editor.evaluate((root) => {
      const { editor: handle } = window.composerFixture;
      const text = handle.getSnapshot().text;
      handle.setText(text, { start: 0, end: text.length });
      const clipboardData = new DataTransfer();
      root.dispatchEvent(
        new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }),
      );
      return [clipboardData.getData('text/plain'), clipboardData.getData('text/html')];
    });
    expect(clipboard).toEqual(['/skill arg\n中\n文', '']);

    await page.evaluate(() => {
      const { editor: handle } = window.composerFixture;
      handle.setText('/skill ', { start: 6, end: 6 }, [
        { kind: 'skill', text: '/skill', start: 0, end: 6 },
      ]);
    });
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => window.composerFixture.editor.getSnapshot().text === ' ');
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => window.composerFixture.editor.getReferences().length === 1);

    await page.evaluate(() => {
      const { editor: handle } = window.composerFixture;
      handle.setText('');
      handle.focus(true);
    });
    const cdp = await page.context().newCDPSession(page);
    const beforeIme = await page.evaluate(() => window.composerFixture.changes.length);
    await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
    expect(await page.evaluate(() => window.composerFixture.composition)).toBe(true);
    expect(await page.evaluate(() => window.composerFixture.changes.length)).toBe(beforeIme);
    await cdp.send('Input.insertText', { text: '你' });
    await page.waitForFunction(() => window.composerFixture.editor.getSnapshot().text === '你');
    expect(await page.evaluate(() => window.composerFixture.composition)).toBe(false);
    expect(await page.evaluate(() => window.composerFixture.changes.length)).toBe(beforeIme + 1);

    const quote = '> foo\n> bar';
    await page.evaluate((quoteText) => {
      const { editor: handle } = window.composerFixture;
      handle.setText('a');
      handle.replaceSpan(1, 1, quoteText + 'z', { kind: 'quote', text: quoteText, id: 'quote' });
    }, quote);
    const quoteChip = editor.locator('[data-reference-kind=quote]');
    expect(await quoteChip.textContent()).toBe(quote);
    expect(
      await quoteChip.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
      }),
    ).toBe(2);

    const copiedQuote = await editor.evaluate((root, quoteText) => {
      const { editor: handle } = window.composerFixture;
      handle.setText('a' + quoteText + 'z', { start: 1, end: quoteText.length + 1 });
      const clipboardData = new DataTransfer();
      root.dispatchEvent(
        new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }),
      );
      handle.setText('a' + quoteText + 'z', {
        start: quoteText.length + 1,
        end: quoteText.length + 1,
      });
      return clipboardData.getData('text/plain');
    }, quote);
    expect(copiedQuote).toBe(quote);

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
      const { editor: handle } = window.composerFixture;
      const persisted = structuredClone({
        text: handle.getSnapshot().text,
        references: handle.getReferences(),
      });
      handle.setText('');
      handle.setText(persisted.text, undefined, persisted.references);
    });
    expect(await editor.locator('[data-reference-kind=quote]').textContent()).toBe(quote);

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
    expect(await highlighted()).toEqual([]);
    await editor.pressSequentially('n');
    expect(await editor.innerText()).toBe('/plan');
    expect(await highlighted()).toEqual(['/plan']);
    const commandStyle = await editor.evaluate((root) => {
      const highlight = getComputedStyle(root, '::highlight(atelier-composer-command)');
      return {
        color: highlight.color,
        background: highlight.backgroundColor,
        decoration: highlight.textDecorationLine,
      };
    });
    expect(commandStyle.color).toMatch(/^color\(srgb /u);
    expect(commandStyle.background).toBe('rgba(0, 0, 0, 0)');
    expect(commandStyle.decoration).toBe('underline');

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
    expect(await highlighted()).toEqual([]);
    await editor.press('Backspace');
    expect(await highlighted()).toEqual(['/plan']);
    await editor.pressSequentially(' off');
    expect(await highlighted()).toEqual(['/plan']);
    await editor.press('Enter');
    expect(await page.evaluate(() => window.composerFixture.submittedText)).toBe('/plan off');

    await page.evaluate(() => window.composerFixture.editor.setText('/plan '));
    expect(await highlighted()).toEqual(['/plan']);
    const beforeGoal = await page.evaluate(() => window.composerFixture.changes.length);
    await cdp.send('Input.imeSetComposition', {
      text: 'renwu',
      selectionStart: 5,
      selectionEnd: 5,
    });
    expect(await page.evaluate(() => window.composerFixture.changes.length)).toBe(beforeGoal);
    expect(await highlighted()).toEqual(['/plan']);
    await cdp.send('Input.insertText', { text: '任务' });
    await page.waitForFunction(
      () => window.composerFixture.editor.getSnapshot().text === '/plan 任务',
    );
    expect(await highlighted()).toEqual(['/plan']);
    expect(await page.evaluate(() => window.composerFixture.editor.getReferences())).toEqual([]);
    await editor.press('Enter');
    expect(await page.evaluate(() => window.composerFixture.submittedText)).toBe('/plan 任务');

    await page.evaluate(() => window.composerFixture.editor.setText(' \n/plan 换行'));
    expect(await highlighted()).toEqual(['/plan']);
    await page.evaluate(() => window.composerFixture.editor.setText('draft mentions /plan'));
    expect(await highlighted()).toEqual([]);

    const captureFlush = await editor.evaluate((root) => {
      const { editor: handle } = window.composerFixture;
      handle.setText('before');
      handle.focus(true);
      document.execCommand('insertText', false, '!');
      const beforeKey = handle.getSnapshot().text;
      root.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      return [beforeKey, window.composerFixture.submittedText];
    });
    expect(captureFlush).toEqual(['before', 'before!']);

    const prefix = 'a'.repeat(38);
    await page.evaluate(
      (p) => window.composerFixture.editor.setText(p + 'z', { start: 38, end: 38 }),
      prefix,
    );
    await cdp.send('Input.imeSetComposition', {
      text: 'nihao',
      selectionStart: 5,
      selectionEnd: 5,
    });
    await cdp.send('Input.insertText', { text: '你好' });
    await page.waitForFunction(
      (p) => window.composerFixture.editor.getSnapshot().text === p + '你z',
      prefix,
      { timeout: 2000 },
    );
    await page.keyboard.type('x');
    await page.keyboard.press('Shift+Enter');
    expect(await page.evaluate(() => window.composerFixture.editor.getSnapshot().text)).toBe(
      prefix + '你z',
    );

    await page.getByRole('button', { name: 'outside' }).click();
    await page.evaluate(() => window.composerFixture.editor.setText('external'));
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('outside');
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});
