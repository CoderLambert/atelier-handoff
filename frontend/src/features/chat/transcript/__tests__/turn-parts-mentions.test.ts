/**
 * @file 验证对话气泡中的文件与点名徽章。
 * @implementation 用宿主 TooltipProvider 渲染静态标记，核对文件路径、多个角色及非点名上下文。
 * @updated 2027-01-02T00:58:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '@components/ui/tooltip';
import { renderMentionText, UserMessageBubble } from '../turn-parts';

function render(text: string) {
  return renderToStaticMarkup(
    createElement(TooltipProvider, null, renderMentionText(text, 'test')),
  );
}

test('file badges do not swallow usernames or traversal paths', () => {
  const html = render(
    'Hi @alice, please check @src/app.ts:L9, @README.md, @docs/ and ignore @../secret.env',
  );
  assert.equal(html.match(/composer-file-mention-badge/g)?.length, 3);
  for (const name of ['app.ts:L9', 'README.md', 'docs/'])
    assert.ok(html.includes(`>${name}</strong>`));
  const badges = [...html.matchAll(/class="file-mention-name">([^<]+)</g)].map((match) => match[1]);
  assert.deepEqual(badges, ['app.ts:L9', 'README.md', 'docs/']);
  assert.match(html, /class="file-mention-dir">src\//);
  assert.ok(html.includes('Hi @alice,'));
  assert.ok(html.includes('ignore @../secret.env'));
});

test('history shows literal requests, including repeats, not task confirmations', () => {
  const html = render('请：@agent-api，@agent-doc。@agent-api @agent-doc/spec.md');
  assert.equal(html.match(/data-agent-mention=/g)?.length, 3);
  assert.equal(html.match(/composer-file-mention-badge/g)?.length, 1);
  assert.doesNotMatch(html, /已派发|已加载|dispatched|loaded/i);
});

test('code, escapes, quotes, paths and malformed slugs never become mentions', () => {
  for (const value of [
    '` @agent-api `',
    '`` a ` @agent-api ``',
    '```js\n@agent-api\n```',
    '~~~\n@agent-api\n~~~',
    '    @agent-api',
    '\\@agent-api',
    '> @agent-api',
    'me@agent-api',
    '@agent-api.ts',
    '@agent-api/path',
    '@agent-a',
    '@agent-api-',
    '@agent-api_foo',
  ]) {
    assert.doesNotMatch(render(value), /data-agent-mention=/, value);
  }
});

test('quote-like lines inside fenced code never restart historical role detection', () => {
  const text = '```ts\n> quoted\n@agent-doc\n```\n@agent-api';
  const html = renderToStaticMarkup(
    createElement(
      TooltipProvider,
      null,
      createElement(UserMessageBubble, {
        text,
        run: undefined,
        attachments: [],
        contextRestarted: false,
      }),
    ),
  );
  assert.doesNotMatch(html, /data-agent-mention="doc"/);
  assert.match(html, /data-agent-mention="api"/);
});
