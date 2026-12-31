/**
 * @file 验证对话消息气泡中 @ 文件引用徽章渲染过滤，避免将普通 @username 或 .. 越界路径误渲染为文件徽章。
 * @implementation 使用 renderToStaticMarkup 校验 renderMentionText 对普通用户提及、父目录越界路径与合法文件路径/行号引用的区分。
 * @updated 2027-01-01T02:14:35+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { TooltipProvider } from '@components/ui/tooltip';
import { renderToStaticMarkup } from 'react-dom/server';
import { renderMentionText } from '../turn-parts';

test('renderMentionText renders file paths as badges while keeping @alice and .. traversal mentions as plain text', () => {
  const html = renderToStaticMarkup(
    createElement(
      TooltipProvider,
      null,
      renderMentionText(
        'Hi @alice, please check @src/app.ts:L9, @README.md, @docs/ and ignore @../secret.env',
        'test',
      ),
    ),
  );

  const badges = [...html.matchAll(/class="file-mention-name">([^<]+)</g)].map((match) => match[1]);
  assert.deepEqual(badges, ['app.ts:L9', 'README.md', 'docs/']);
  assert.match(html, /class="file-mention-dir">src\//);
  assert.ok(html.includes('Hi @alice,'));
  assert.ok(html.includes('ignore @../secret.env'));
});
