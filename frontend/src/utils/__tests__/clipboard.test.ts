/**
 * @file 覆盖统一剪贴板读写工具在桌面宿主 RPC 与纯 Web 模式下的路由与回退行为。
 * @implementation 验证 Electron 桌面模式下优先走主进程剪贴板（含 Linux selection 空串自动回退 clipboard），以及纯 Web 模式回退到 navigator.clipboard。
 * @updated 2026-12-25T18:18:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readClipboardText, writeClipboardText } from '../clipboard';

async function withGlobals(
  globals: {
    window?: unknown;
    navigator?: unknown;
  },
  fn: () => Promise<void>,
): Promise<void> {
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    if ('window' in globals) {
      Object.defineProperty(globalThis, 'window', {
        value: globals.window,
        configurable: true,
        writable: true,
      });
    }
    if ('navigator' in globals) {
      Object.defineProperty(globalThis, 'navigator', {
        value: globals.navigator,
        configurable: true,
        writable: true,
      });
    }
    await fn();
  } finally {
    if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
    else delete (globalThis as { window?: unknown }).window;
    if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
    else delete (globalThis as { navigator?: unknown }).navigator;
  }
}

test('writeClipboardText and readClipboardText prefer Electron desktop RPC over navigator.clipboard', async () => {
  const calls: Array<{ method: string; input: unknown }> = [];
  let clipboardBuf = '';
  let selectionBuf = '';

  await withGlobals(
    {
      window: {
        atelierRpc: {
          async invoke(method: string, input: unknown) {
            calls.push({ method, input });
            if (method === 'clipboard.writeText') {
              clipboardBuf = (input as { text: string }).text;
              return undefined;
            }
            if (method === 'clipboard.readText') {
              const sel = (input as { selection?: string }).selection;
              return sel === 'selection' ? selectionBuf : clipboardBuf;
            }
            throw new Error(`Unexpected RPC ${method}`);
          },
        },
      },
      navigator: {
        clipboard: {
          writeText: async () => {
            throw new Error('Wayland renderer clipboard denied');
          },
          readText: async () => {
            throw new Error('Wayland renderer clipboard denied');
          },
        },
      },
    },
    async () => {
      const written = await writeClipboardText('rg "monokai-pro" ~/.config/nvim');
      assert.deepEqual(written, { via: 'desktop' });
      assert.equal(clipboardBuf, 'rg "monokai-pro" ~/.config/nvim');

      // Standard clipboard read
      const readClip = await readClipboardText();
      assert.deepEqual(readClip, { text: 'rg "monokai-pro" ~/.config/nvim', via: 'desktop' });

      // Linux middle-click selection read falls back to clipboard when primary selection is empty
      selectionBuf = '';
      const readEmptySel = await readClipboardText('selection');
      assert.deepEqual(readEmptySel, { text: 'rg "monokai-pro" ~/.config/nvim', via: 'desktop' });

      // Linux middle-click uses primary selection when populated
      selectionBuf = 'primary-only-text';
      const readNonEmptySel = await readClipboardText('selection');
      assert.deepEqual(readNonEmptySel, { text: 'primary-only-text', via: 'desktop' });
    },
  );

  assert.equal(calls.length, 5);
});

test('writeClipboardText and readClipboardText fall back cleanly to navigator.clipboard in pure Web mode', async () => {
  let webClipboard = '';
  await withGlobals(
    {
      window: {},
      navigator: {
        clipboard: {
          writeText: async (text: string) => {
            webClipboard = text;
          },
          readText: async () => webClipboard,
        },
      },
    },
    async () => {
      assert.deepEqual(await writeClipboardText('hello-web'), { via: 'navigator' });
      assert.deepEqual(await readClipboardText(), { text: 'hello-web', via: 'navigator' });
    },
  );
});
