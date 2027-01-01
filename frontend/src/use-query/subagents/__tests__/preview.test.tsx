/**
 * @file 回归片段和文件差异的显式模型预览、取消与过期保护。
 * @implementation happy-dom 挂载真实业务组件与 QueryClient，仅替换网络传输，故意让取消后的响应仍然到达。
 * @updated 2026-12-31T23:01:00+08:00
 */
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  subagentOperationInputSchema,
  type SubagentOperationInput,
} from '@shared/subagents/operations';
import type { PluginSnippetItem, SnippetPackFile } from '@shared/editor-extensions';
import { gitKeys } from '@/use-query/git/keys';

const dom = new Window({ url: 'http://localhost/' });
const originalFetch = globalThis.fetch;
let root: Root;
let client: QueryClient;
let SnippetGeneration: typeof import('@features/snippet-studio/snippet-generation').SnippetGeneration;
let GitFileDetailPane: typeof import('@features/git/files/detail-pane').GitFileDetailPane;
let TooltipProvider: typeof import('@components/ui/tooltip').TooltipProvider;
const calls: {
  url: string;
  request: SubagentOperationInput;
  signal?: AbortSignal | null;
  reply: (output: unknown, override?: Record<string, unknown>) => void;
}[] = [];
const unexpected: string[] = [];
const snippet = { prefix: 'demo', body: ['const a = 1;', '$0'], detail: ' untouched ' };
const pack: SnippetPackFile = {
  id: 'pack',
  schemaVersion: 2,
  name: 'Demo',
  enabled: true,
  languages: ['typescript'],
  snippets: [snippet],
};
const accepted: PluginSnippetItem[] = [];
const generate = 'Generate preview';
const accept = 'Replace draft body without saving';
const review = 'Review this diff with AI';
const diff = 'diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-before\n+after\n';
const finding = { path: 'a', line: 1, message: 'Check this change', evidence: 'after' };

before(async () => {
  for (const key of [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'Element',
    'Node',
    'NodeFilter',
    'Event',
    'CustomEvent',
    'FocusEvent',
    'MouseEvent',
    'PointerEvent',
    'KeyboardEvent',
    'HTMLInputElement',
    'HTMLTextAreaElement',
    'HTMLButtonElement',
    'SVGElement',
    'DocumentFragment',
    'DOMRect',
    'MutationObserver',
    'ResizeObserver',
    'getComputedStyle',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ] as const) {
    Object.defineProperty(globalThis, key, { value: dom[key], configurable: true, writable: true });
  }
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  ({ SnippetGeneration } = await import('@features/snippet-studio/snippet-generation'));
  ({ GitFileDetailPane } = await import('@features/git/files/detail-pane'));
  ({ TooltipProvider } = await import('@components/ui/tooltip'));
  const { uiI18n } = await import('@/i18n');
  await uiI18n.changeLanguage('en');
});
beforeEach(async () => {
  const { createRoot } = await import('react-dom/client');
  root = createRoot(document.body.appendChild(document.createElement('div')));
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  accepted.length = calls.length = unexpected.length = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === '/api/bootstrap') return Response.json({ csrfToken: 'test' });
    if (
      !url.endsWith('/subagents/invoke') ||
      init?.method !== 'POST' ||
      typeof init.body !== 'string'
    ) {
      unexpected.push(url);
      return Response.json({}, { status: 400 });
    }
    const request = subagentOperationInputSchema.parse(JSON.parse(init.body));
    const { operationId, objectVersion } = request;
    return new Promise<Response>((resolve) =>
      calls.push({
        url,
        request,
        signal: init.signal,
        reply: (output, override) =>
          resolve(Response.json({ operationId, objectVersion, output, ...override })),
      }),
    );
  };
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  document.body.replaceChildren();
  assert.deepEqual(unexpected, []);
});
after(() => {
  globalThis.fetch = originalFetch;
  dom.close();
});
async function update(action: () => void) {
  await act(async () => {
    action();
    await delay(10);
  });
}
async function render(content: ReactNode) {
  await update(() =>
    root.render(
      <QueryClientProvider client={client}>
        <TooltipProvider>{content}</TooltipProvider>
      </QueryClientProvider>,
    ),
  );
}
function button(label: string) {
  const element = [...document.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === label,
  );
  assert.ok(element, `${label}: ${document.body.textContent}`);
  return element;
}
async function click(label: string) {
  await update(() => button(label).click());
}
async function fill(value: string) {
  const area = document.querySelector('textarea');
  assert.ok(area);
  await update(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(area), 'value')?.set?.call(area, value);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function call(index: number) {
  const value = calls[index];
  assert.ok(value, `Expected request ${index}`);
  return value;
}
function showSnippet(
  options: {
    projectId?: string;
    baseline?: string;
    pack?: SnippetPackFile;
    readOnly?: boolean;
  } = {},
) {
  return render(
    <SnippetGeneration
      projectId={options.projectId ?? 'p/a'}
      baseline={options.baseline ?? 'v1'}
      pack={options.pack ?? pack}
      snippet={snippet}
      onAccept={options.readOnly ? undefined : (value) => accepted.push(value)}
    />,
  );
}
async function prepare(readOnly = false) {
  await showSnippet({ readOnly });
  await click('AI snippet preview');
  assert.equal(button(generate).disabled, true);
  await fill('build a function');
  assert.equal(calls.length, 0);
  await update(() => {
    const submit = button(generate);
    submit.click();
    submit.click();
  });
  assert.equal(calls.length, 1);
}
function showDiff(path = 'a', enabled = true, comparing = false) {
  const key = gitKeys.diff('p', 'tree', path, 'unstaged');
  if (!client.getQueryData(key)) client.setQueryData(key, { text: diff, binary: false });
  return render(
    <GitFileDetailPane
      projectId="p"
      treeId="tree"
      current={{ path, layer: 'unstaged' }}
      activeFile={{ path, index: ' ', worktree: 'M', kind: 'tracked' }}
      reviewEnabled={enabled}
      hasBothLayers={comparing}
      comparing={comparing}
      split={false}
      fullSource="worktree"
      onSelectLayer={() => {}}
      onToggleComparing={() => {}}
      onToggleSplit={() => {}}
      onOpenFile={() => {}}
    />,
  );
}

test('snippet generation is explicit, preview only, and replaces only the local body after confirmation', async () => {
  await prepare();
  const { url, request, reply } = call(0);
  assert.equal(url, '/api/projects/p%2Fa/subagents/invoke');
  assert.equal(request.operationId, 'generate-snippet');
  assert.match(request.objectVersion, /^v1:/);
  assert.deepEqual(request.input, {
    language: 'typescript',
    requirement: 'build a function',
    current: 'const a = 1;\n$0',
  });
  await update(() => reply({ code: '<img src=x>\n$0' }));
  assert.equal(document.querySelector('img'), null);
  assert.deepEqual(accepted, []);
  await click(accept);
  assert.deepEqual(accepted, [{ ...snippet, body: ['<img src=x>', '$0'] }]);
  assert.equal(calls.length, 1);
});

test('dirty input, draft edits, baseline changes and project switch invalidate late responses', async () => {
  await prepare();
  await fill('revised');
  assert.ok(call(0).signal?.aborted);
  await click(generate);
  assert.notEqual(call(0).request.objectVersion, call(1).request.objectVersion);
  await update(() => call(1).reply({ code: 'fresh' }));
  await update(() => call(0).reply({ code: 'stale' }));
  assert.match(document.body.textContent, /fresh/);
  assert.doesNotMatch(document.body.textContent, /stale/);
  await showSnippet({ pack: { ...pack, name: 'changed' } });
  assert.doesNotMatch(document.body.textContent, /fresh/);
  await click(generate);
  await showSnippet({ baseline: 'v2' });
  assert.ok(call(2).signal?.aborted);
  await click(generate);
  await showSnippet({ projectId: 'other', baseline: 'v2' });
  assert.ok(call(3).signal?.aborted);
  await update(() => {
    call(2).reply({ code: 'stale' });
    call(3).reply({ code: 'stale' });
  });
  assert.doesNotMatch(document.body.textContent, /stale/);
  assert.equal(calls.length, 4);
});

test('refuses wrong versions, wrong operations and oversized bodies; keeps the request on retry, read-only cannot apply', async () => {
  await prepare(true);
  await update(() => call(0).reply({ code: 'stale' }, { objectVersion: 'wrong' }));
  assert.doesNotMatch(document.body.textContent, /stale/);
  await click(generate);
  await update(() =>
    call(1).reply({ summary: 'wrong', findings: [] }, { operationId: 'review-diff' }),
  );
  assert.ok(document.querySelector('[role=alert]'));
  await click(generate);
  await update(() => call(2).reply({ code: 'x'.repeat(8193) }));
  assert.ok(document.querySelector('[role=alert]'));
  await click(generate);
  await update(() => call(3).reply({ code: 'readonly' }));
  assert.match(document.body.textContent, /readonly/);
  assert.ok(!document.body.textContent.includes(accept));
  assert.equal(document.querySelector('textarea')?.value, 'build a function');
  await click('Discard preview');
  assert.doesNotMatch(document.body.textContent, /readonly/);
  assert.deepEqual(accepted, []);
});

test('real file detail reviews only the visible patch and discards results after a change or cancellation', async () => {
  await showDiff();
  assert.equal(calls.length, 0);
  await click(review);
  assert.equal(call(0).request.operationId, 'review-diff');
  assert.deepEqual(call(0).request.input, { diff });
  await update(() => call(0).reply({ summary: 'Review result', findings: [finding] }));
  assert.match(document.body.textContent, /Review result/);
  assert.equal(document.querySelector('bdi')?.textContent, 'a:1');
  assert.match(document.body.textContent, /Evidence after/);
  await update(() =>
    client.setQueryData(gitKeys.diff('p', 'tree', 'a', 'unstaged'), {
      text: diff.replace('after', 'new'),
      binary: false,
    }),
  );
  assert.doesNotMatch(document.body.textContent, /Review result/);
  await click(review);
  await click('Cancel');
  assert.ok(call(1).signal?.aborted);
  await click(review);
  await showDiff('b');
  assert.ok(call(2).signal?.aborted);
  await click(review);
  await showDiff('b', false);
  assert.ok(call(3).signal?.aborted);
  await update(() => {
    for (const item of calls.slice(1)) item.reply({ summary: 'Late', findings: [] });
  });
  await showDiff('b');
  assert.doesNotMatch(document.body.textContent, /Late/);
  assert.equal(calls.length, 4);
});

test('Chinese controls isolate staged and unstaged previews; closing the snippet aborts generation', async () => {
  const { uiI18n } = await import('@/i18n');
  await uiI18n.changeLanguage('zh-CN');
  try {
    await showSnippet();
    await click('AI 片段预览');
    await fill('生成示例');
    assert.match(document.body.textContent, /发给模型/);
    await click('生成预览');
    await click('AI 片段预览');
    assert.ok(call(0).signal?.aborted);
    await update(() => call(0).reply({ code: 'ignored' }));
    const staged = diff.replace('after', 'staged');
    client.setQueryData(gitKeys.diff('p', 'tree', 'a', 'staged'), { text: staged, binary: false });
    await showDiff('a', true, true);
    const buttons = [...document.querySelectorAll('button')].filter(
      (item) => item.textContent.trim() === '用模型审查此 Diff',
    );
    assert.equal(buttons.length, 2);
    assert.equal(calls.length, 1);
    await update(() => buttons[0]?.click());
    assert.deepEqual(call(1).request.input, { diff: staged });
    await update(() => call(1).reply({ summary: '检查完毕', findings: [] }));
    assert.match(document.body.textContent, /仍需人工核对/);
    await update(() => buttons[1]?.click());
    assert.deepEqual(call(2).request.input, { diff });
    await update(() => call(2).reply({ summary: '发现问题', findings: [finding] }));
    assert.match(document.body.textContent, /证据 after/);
  } finally {
    await act(async () => {
      await uiI18n.changeLanguage('en');
    });
  }
});

test('missing evidence fails closed, and binary or out-of-budget patches never invoke a model', async () => {
  await showDiff();
  await click(review);
  await update(() =>
    call(0).reply({ summary: 'not valid', findings: [{ ...finding, evidence: '' }] }),
  );
  assert.doesNotMatch(document.body.textContent, /not valid/);
  assert.ok(document.querySelector('[role=alert]'));
  const key = gitKeys.diff('p', 'tree', 'a', 'unstaged');
  await update(() => client.setQueryData(key, { text: 'Binary files differ', binary: true }));
  assert.ok(!document.body.textContent.includes(review));
  await update(() => client.setQueryData(key, { text: 'x'.repeat(48001), binary: false }));
  await click(review);
  assert.match(document.body.textContent, /48,000/);
  assert.equal(calls.length, 1);
});
