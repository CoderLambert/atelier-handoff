/**
 * @file 验证 Codex 原生扩展清单的状态与文本边界。
 * @implementation 检查未读取、空结果、重复名称、外部文本转义和缺失清单的区别。
 * @updated 2027-01-01T20:27:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CodexExtensionList, CodexExtensionPanel } from '../engine-picker/codex-extensions';

test('a new Codex session shows profile risk without a control to load extensions', () => {
  const client = new QueryClient();
  const render = (trusted?: boolean) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(CodexExtensionPanel, { trusted }),
      ),
    );
  const trusted = render(true);
  assert.match(trusted, /data-variant="warning"/);
  assert.doesNotMatch(trusted, /<button/);
  assert.match(render(false), /data-variant="secondary"/);
  assert.notEqual(render(), trusted);
  assert.equal(client.isFetching(), 0);
  client.clear();
});

test('native names are inert and an unreadable list differs from an empty one', () => {
  const markup = renderToStaticMarkup(
    createElement(CodexExtensionList, {
      data: {
        trusted: true,
        skills: ['<script>', '<script>'],
        plugins: null,
        hooks: [],
        mcp: ['example'],
      },
    }),
  );
  assert.doesNotMatch(markup, /<script>/);
  assert.equal(markup.match(/&lt;script&gt;/gu)?.length, 2);
  assert.match(markup, /无法读取|Unavailable/);
  assert.match(markup, /未列出任何项|None listed/);
  assert.match(markup, /example/);
});
