/**
 * @file 验证前端消息 Markdown 代码块复制按钮的桌面优先与浏览器剪贴板回退。
 * @implementation 通过 Playwright component fixture 与 browser-stubs/runtime-shell 套件验证桌面 RPC 优先写入与 RPC 拒绝时回退至 navigator.clipboard。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  installClipboardStub,
  installDesktopRpcStub,
  readClipboardWrites,
  readDesktopRpcCalls,
  setDesktopRpcRejectMethods,
} from '#e2e/component/browser-stubs.js';
import { expect, test } from '#e2e/component-fixtures.js';
import { REPO_ROOT } from '#e2e/drivers/env.js';

const ENTRY_CODE = `
  import { Markdown } from '@/features/chat/markdown';
  import { renderAtelierComponent } from '@/test-helpers/component-runtime-shell';

  const md = '说明文字\\n\\n\`\`\`ts\\nconst x = 1;\\nconsole.log(x);\\n\`\`\`\\n\\n行内 \`inline\`。';
  await renderAtelierComponent(<Markdown text={md} />, { queryClient: false });
`;

test('code block copy button prefers desktop RPC and falls back to navigator.clipboard when rejected', async ({
  page,
  mountBundle,
}) => {
  const styles = readFileSync(path.join(REPO_ROOT, 'packages/markdown/dist/style.css'), 'utf8');
  await page.setViewportSize({ width: 1024, height: 768 });
  await installClipboardStub(page);
  await installDesktopRpcStub(page);

  await mountBundle({
    headHtml: `<style>${styles}</style>`,
    entryCode: ENTRY_CODE,
  });

  const copyButton = page.locator('[data-streamdown="code-block-copy-button"]');
  await copyButton.waitFor();
  expect(await copyButton.isEnabled()).toBe(true);

  // 1. Primary path: desktop RPC succeeds
  await copyButton.click();
  await page
    .locator('[data-streamdown="code-block"] output')
    .filter({ hasText: '已复制' })
    .waitFor();
  expect(await readDesktopRpcCalls(page, 'clipboard.writeText')).toEqual([
    { method: 'clipboard.writeText', input: { text: 'const x = 1;\nconsole.log(x);\n' } },
  ]);
  expect(await readClipboardWrites(page)).toEqual([]);

  // Wait for copied timeout reset (2s) before retrying in fallback mode
  await page.locator('[data-streamdown="code-block"] output').waitFor({ state: 'detached' });

  // 2. Fallback path: desktop RPC rejects, falls back to navigator.clipboard
  await setDesktopRpcRejectMethods(page, ['clipboard.writeText']);
  await copyButton.click();
  await page
    .locator('[data-streamdown="code-block"] output')
    .filter({ hasText: '已复制' })
    .waitFor();
  expect(await readClipboardWrites(page)).toEqual(['const x = 1;\nconsole.log(x);\n']);
});
