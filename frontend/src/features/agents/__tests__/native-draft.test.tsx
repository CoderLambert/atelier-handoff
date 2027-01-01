/**
 * @file 验证智能体管理页原生草稿、对话导入与确认保存。
 * @implementation happy-dom 挂载真实页面和 QueryClient，覆盖源码冲突、预览过期与确认边界。
 * @updated 2027-01-02T01:20:33+08:00
 */
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { keys } from '@/use-query/workspace/keys';
import type { SubagentCatalogItem } from '@shared/subagents/schema';

const dom = new Window({ url: 'http://localhost/' });
const originalFetch = globalThis.fetch;
let root: Root;
let client: QueryClient;
let AgentsPage: typeof import('../index').default;
const project = { id: 'p', name: 'One', path: '/one', available: true, createdAt: '', branch: '' };
const markdown =
  '---\nname: audit\ndescription: inspect\ntools: Read\n---\n\nInspect <img src=x>\n';
const receipt = {
  previewOnly: true,
  conflictsChecked: false,
  name: 'audit',
  target: '.claude/agents/audit.md',
  tools: ['Read'],
  warnings: [],
  markdown,
  digest: 'chat-only',
};
const digest = 'a'.repeat(64);
const confirmationId = '0e418748-d0e8-4164-89f4-b7ce8fa45b57';
const preview = { ...receipt, conflictsChecked: true, digest, confirmationId };
const calls: { url: string; body: unknown; signal?: AbortSignal | null }[] = [];
let onPreview: () => Response | Promise<Response>;
let onApply: () => Response | Promise<Response>;
let nativeItems: SubagentCatalogItem[];
let onManage: (body: unknown) => Response;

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
    'InputEvent',
    'MouseEvent',
    'PointerEvent',
    'KeyboardEvent',
    'HTMLInputElement',
    'HTMLTextAreaElement',
    'HTMLButtonElement',
    'HTMLSelectElement',
    'HTMLFormElement',
    'HTMLOptionElement',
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
  ({ default: AgentsPage } = await import('../index'));
  const { uiI18n } = await import('@/i18n');
  await uiI18n.changeLanguage('en');
});
after(() => {
  globalThis.fetch = originalFetch;
  dom.close();
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  document.body.replaceChildren();
});
async function render(id = 'p') {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AgentsPage
          projects={[project, { ...project, id: 'q', name: 'Two', path: '/two' }]}
          projectId={id}
          onOpenSession={() => {}}
        />
      </QueryClientProvider>,
    ),
  );
  await tick();
}
async function tick() {
  await act(async () => {
    await delay(10);
  });
}
function button(text: string) {
  const found = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
  assert.ok(found, `${text}: ${document.body.textContent}`);
  return found;
}
async function click(text: string) {
  await act(async () => button(text).click());
  await tick();
}
function control(label: string) {
  const node = [...document.querySelectorAll('label')].find((l) => l.textContent.trim() === label);
  assert.ok(node, label);
  const element = document.getElementById(node.htmlFor);
  assert.ok(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement);
  return element;
}
async function fill(label: string, value: string) {
  const el = control(label);
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
beforeEach(async () => {
  const { createRoot } = await import('react-dom/client');
  root = createRoot(document.body.appendChild(document.createElement('div')));
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  calls.length = 0;
  onPreview = () => Response.json(preview);
  onApply = () => Response.json({ saved: true, target: receipt.target, reloaded: false });
  nativeItems = [];
  onManage = () => Response.json({}, { status: 500 });
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({
      url,
      signal: init?.signal,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    if (url === '/api/bootstrap') return Response.json({ csrfToken: 'test' });
    if (url.endsWith('/preview?mode=edit')) return onPreview();
    if (url.endsWith('/apply?mode=edit')) return onApply();
    if (url.endsWith('/manage?mode=edit')) return onManage(calls.at(-1)?.body);
    if (url.endsWith('/subagents?mode=edit'))
      return Response.json({
        projectId: url.split('/')[3],
        mode: 'edit',
        previewOnly: true,
        complete: true,
        items: nativeItems,
        issues: [],
      });
    return Response.json({ items: [] });
  };
  await render();
  await click('New native agent');
});
async function form() {
  await fill('Agent name', 'audit');
  await fill('Short introduction', 'inspect');
  await fill('Instructions', 'Inspect <img src=x>');
}
const writes = () => calls.filter(({ url }) => url.endsWith('/apply?mode=edit'));
const previews = () => calls.filter(({ url }) => url.endsWith('/preview?mode=edit'));

test('native management uses the read snapshot and confirms only project file changes', async () => {
  const id = 'c'.repeat(64);
  const version = 'a'.repeat(64);
  const editVersion = 'b'.repeat(64);
  const original =
    '---\r\nname: audit\r\ndescription: "inspect" # note\r\nextra: true\r\n---\r\nFull prompt\r\n';
  const projectItem: SubagentCatalogItem = {
    id,
    version,
    source: 'project_file',
    sdkName: 'audit',
    name: 'audit',
    slug: 'audit',
    description: 'inspect',
    location: '.claude/agents/audit.md',
    invocation: 'manual',
    hasUnmappedFields: true,
    tools: ['Read'],
    missingTools: [],
  };
  nativeItems = [
    projectItem,
    { ...projectItem, id: 'user_file:personal', source: 'user_file', name: 'personal' },
  ];
  const updated = original.replace('"inspect"', '"Review: changes"');
  let canWithdraw = false;
  let shouldFail = true;
  let saved = original;
  onManage = (body) => {
    assert.ok(body && typeof body === 'object' && 'action' in body);
    if (body.action === 'update') {
      if (shouldFail) return Response.json({ error: { message: 'stale' } }, { status: 409 });
      assert.ok('markdown' in body && typeof body.markdown === 'string');
      saved = body.markdown;
      canWithdraw = true;
      nativeItems = nativeItems.map((item) =>
        item.id === id ? { ...item, description: 'Review: changes' } : item,
      );
      return Response.json({ markdown: saved });
    }
    if (body.action === 'withdraw') {
      saved = original;
      nativeItems = nativeItems.map((item) => (item.id === id ? projectItem : item));
      return Response.json({ markdown: original });
    }
    return Response.json({
      markdown: saved,
      version: editVersion,
      withdrawal: canWithdraw ? 'restore' : 'none',
    });
  };
  const manage = () => calls.filter(({ url }) => url.endsWith('/manage?mode=edit'));
  client.setQueryData(['subagents', 'p', 'readonly'], {});
  await click('Cancel');
  await click('Refresh');
  const summary = document.querySelector('summary');
  assert.ok(summary);
  await act(async () => summary.click());
  assert.equal(
    [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Edit description')
      .length,
    1,
  );
  await click('Edit description');
  assert.deepEqual(
    manage().map(({ body }) => body),
    [{ action: 'read', id, version }],
  );
  assert.equal(control('New description').value, 'inspect');
  assert.equal(button('Confirm description change').disabled, true);
  await fill('New description', 'Review: changes');
  assert.equal(manage().length, 1);
  await click('Confirm description change');
  assert.deepEqual(manage().at(-1)?.body, {
    action: 'update',
    id,
    version: editVersion,
    markdown: updated,
    confirmed: true,
  });
  assert.equal(control('New description').value, 'Review: changes');
  assert.equal(button('Confirm description change').disabled, true);
  assert.match(document.querySelector('[role=dialog]')?.textContent ?? '', /refresh/i);
  await click('Cancel');
  await click('Withdraw');
  assert.deepEqual(manage().at(-1)?.body, { action: 'read', id, version });
  assert.equal(manage().length, 3);
  assert.equal(button('Confirm withdrawal').disabled, true);
  await click('Cancel');
  assert.equal(manage().length, 3);
  shouldFail = false;
  await click('Edit description');
  await fill('New description', 'Review: changes');
  await act(async () => {
    const confirm = button('Confirm description change');
    confirm.click();
    confirm.click();
  });
  await tick();
  assert.equal(manage().length, 5);
  assert.equal(document.querySelector('[role=dialog]'), null);
  assert.match(document.body.textContent, /Updated the description in/);
  await click('Withdraw');
  assert.equal(button('Confirm withdrawal').disabled, false);
  const beforeCancel = manage().length;
  await click('Cancel');
  assert.equal(manage().length, beforeCancel);
  await click('Withdraw');
  await click('Confirm withdrawal');
  assert.deepEqual(manage().at(-1)?.body, {
    action: 'withdraw',
    id,
    version: editVersion,
    confirmed: true,
  });
  assert.equal(document.querySelector('[role=dialog]'), null);
  assert.match(document.body.textContent, /Withdrew the latest Atelier change/);
  assert.equal(client.getQueryState(['subagents', 'p', 'readonly'])?.isInvalidated, true);
});

test('form preview is inert; confirmation sends the original input once and refreshes both modes', async () => {
  client.setQueryData(['subagents', 'p', 'readonly'], {});
  await form();
  await click('Preview');
  assert.equal(document.querySelector('pre')?.textContent, markdown);
  assert.equal(document.querySelector('img'), null);
  assert.equal(writes().length, 0);
  const input = previews()[0]?.body;
  assert.deepEqual(input, {
    scope: 'project',
    file: 'audit.md',
    draft: {
      kind: 'fields',
      name: 'audit',
      description: 'inspect',
      instructions: 'Inspect <img src=x>',
      tools: ['Read', 'Glob', 'Grep'],
    },
  });
  await act(async () => {
    const save = button('Confirm project save');
    save.click();
    save.click();
  });
  await tick();
  assert.deepEqual(
    writes().map(({ url, body }) => ({ url, body })),
    [
      {
        url: '/api/projects/p/subagents/apply?mode=edit',
        body: { input, digest, confirmationId, confirmed: true },
      },
    ],
  );
  assert.equal(document.querySelector('[role=dialog]'), null);
  assert.match(document.body.textContent, /saved.*refresh/i);
  assert.equal(client.getQueryState(['subagents', 'p', 'readonly'])?.isInvalidated, true);
  assert.equal(calls.filter((c) => c.url === '/api/projects/p/subagents?mode=edit').length, 2);
});

test('a new form preview replaces generated source but asks before replacing manual edits', async () => {
  await form();
  await click('Preview');
  await click('Markdown source');
  assert.equal(control('Markdown source').value, markdown);
  await click('Form');
  await fill('Short introduction', 'latest');
  const latest = markdown.replace('inspect', 'latest');
  onPreview = () => Response.json({ ...preview, markdown: latest });
  await click('Preview');
  await click('Markdown source');
  assert.equal(control('Markdown source').value, latest);
  await fill('Markdown source', latest + 'manual');
  await click('Form');
  await fill('Short introduction', 'third');
  onPreview = () => Response.json(preview);
  await click('Preview');
  await click('Markdown source');
  assert.equal(button('Confirm project save').disabled, true);
  await click('Keep my Markdown');
  assert.equal(control('Markdown source').value, latest + 'manual');
  assert.equal(writes().length, 0);
});

test('catalog hook isolates modes, respects enabled and rejects mismatched project responses', async () => {
  const { useProjectSubagents } = await import('@/use-query/subagents/use-project-subagents');
  function Catalog({ enabled }: { enabled: boolean }) {
    const query = useProjectSubagents('p/space', 'readonly', enabled);
    return <output>{query.data?.projectId ?? query.status}</output>;
  }
  async function show(enabled: boolean) {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Catalog enabled={enabled} />
        </QueryClientProvider>,
      ),
    );
    await tick();
  }
  const requests: string[] = [];
  let projectId = 'q';
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    return Response.json({
      projectId,
      mode: 'readonly',
      previewOnly: true,
      complete: true,
      items: [],
      issues: [],
    });
  };
  await show(false);
  assert.deepEqual(requests, []);
  await show(true);
  assert.deepEqual(requests, ['/api/projects/p%2Fspace/subagents?mode=readonly']);
  assert.equal(document.querySelector('output')?.textContent, 'error');
  projectId = 'p/space';
  await show(false);
  await show(true);
  assert.equal(document.querySelector('output')?.textContent, projectId);
});

test('edits invalidate even delayed previews, cancellation and project changes discard drafts', async () => {
  await form();
  let finish: (response: Response) => void = () => assert.fail('preview request missing');
  onPreview = () =>
    new Promise<Response>((resolve) => {
      finish = resolve;
    });
  await click('Preview');
  await fill('Instructions', 'changed');
  onPreview = () => Response.json({ ...preview, markdown: 'new' });
  await click('Preview');
  finish(Response.json(preview));
  await tick();
  assert.equal(document.querySelector('pre')?.textContent, 'new');
  await fill('Instructions', 'again');
  assert.equal(document.querySelector('pre'), null);
  await click('Cancel');
  await click('New native agent');
  assert.equal(control('Instructions').value, '');
  await form();
  await click('Preview');
  await render('q');
  assert.equal(document.querySelector('[role=dialog]'), null);
  await click('New native agent');
  assert.equal(control('Instructions').value, '');
  assert.equal(writes().length, 0);
});

test('switching projects cancels an in-flight apply and its late result cannot close a new draft', async () => {
  await form();
  await click('Preview');
  let finish: (response: Response) => void = () => assert.fail('apply request missing');
  onApply = () =>
    new Promise<Response>((resolve) => {
      finish = resolve;
    });
  await click('Confirm project save');
  assert.ok(button('Cancel').disabled);
  await render('q');
  await click('New native agent');
  await fill('Agent name', 'another');
  assert.equal(writes()[0]?.signal?.aborted, true);
  finish(Response.json({ saved: true, target: receipt.target, reloaded: true }));
  await tick();
  assert.equal(control('Agent name').value, 'another');
  assert.doesNotMatch(document.body.textContent, /Saved .*audit/);
});

test('imported chat JSON is re-previewed; failed save keeps source but consumes confirmation', async () => {
  await click('From chat');
  await fill('Markdown or preview_subagent JSON', JSON.stringify(receipt));
  await click('Load draft');
  assert.equal(control('Markdown source').value, markdown);
  assert.equal(previews().length, 0);
  await click('Preview');
  assert.deepEqual(previews()[0]?.body, {
    scope: 'project',
    file: 'audit.md',
    draft: { kind: 'markdown', markdown },
  });
  onApply = () => Response.json({ error: { message: 'conflict' } }, { status: 409 });
  await click('Confirm project save');
  assert.equal(control('Markdown source').value, markdown);
  assert.ok(document.querySelector('[role=alert]'));
  assert.equal(document.querySelector('pre'), null);
  assert.equal(writes().length, 1);
  await click('Preview');
  assert.equal(button('Confirm project save').disabled, false);
});

test('personal, unchecked, unmapped and unsafe drafts cannot be written even with a ticket', async () => {
  await form();
  for (const extra of [
    { warnings: ['UNMAPPED_FIELDS'] },
    { tools: ['Bash'] },
    { tools: ['mcp__atelier__web_fetch'] },
    { tools: [] },
    { warnings: ['EMPTY_INSTRUCTIONS'] },
    { confirmationId: 'invalid' },
    { digest: 'wrong' },
    { target: '.claude/agents/other.md' },
    { conflictsChecked: false },
    { confirmationId: undefined },
  ]) {
    onPreview = () => Response.json({ ...preview, ...extra });
    await click('Preview');
    assert.ok(button('Confirm project save').disabled);
  }
  await click('Personal');
  onPreview = () => Response.json({ ...preview, target: '~/' + receipt.target });
  await click('Preview');
  assert.ok(button('Confirm project save').disabled);
  assert.ok(!button('Copy Markdown').disabled);
  assert.equal(writes().length, 0);
});

test('rejects forged confirmations and unsafe targets; raw chat Markdown stays editable after a preview error', async () => {
  await click('From chat');
  for (const value of [
    preview,
    { ...receipt, target: '../outside.md' },
    { ...receipt, confirmationId },
  ]) {
    await fill('Markdown or preview_subagent JSON', JSON.stringify(value));
    await click('Load draft');
    assert.match(document.body.textContent, /complete successful preview_subagent/);
  }
  await fill('Markdown or preview_subagent JSON', markdown);
  await click('Load draft');
  await fill('File name (.md)', '../outside.md');
  await click('Preview');
  assert.equal(previews().length, 0);
  await fill('File name (.md)', 'audit.md');
  onPreview = () => Response.json({ error: { message: 'Name conflict' } }, { status: 409 });
  await click('Preview');
  assert.match(document.body.textContent, /Name conflict/);
  assert.equal(control('Markdown source').value, markdown);
  const edited = markdown + 'More instructions';
  await fill('Markdown source', edited);
  onPreview = () => Response.json({ ...preview, markdown: edited });
  await click('Preview');
  await click('Confirm project save');
  assert.deepEqual(writes()[0]?.body, {
    input: { scope: 'project', file: 'audit.md', draft: { kind: 'markdown', markdown: edited } },
    digest,
    confirmationId,
    confirmed: true,
  });
});

test('Chinese copy-only warning and manual Markdown copy use the full returned source', async () => {
  const { uiI18n } = await import('@/i18n');
  await form();
  onPreview = () =>
    Response.json({ ...preview, warnings: ['UNMAPPED_FIELDS'], confirmationId: undefined });
  await act(async () => {
    await uiI18n.changeLanguage('zh-CN');
  });
  try {
    await click('预览');
    assert.match(document.body.textContent, /含未映射字段/);
    assert.equal(button('确认保存到项目').disabled, true);
    await click('复制 Markdown');
    assert.equal(await navigator.clipboard.readText(), markdown);
    assert.equal(writes().length, 0);
  } finally {
    await act(async () => {
      await uiI18n.changeLanguage('en');
    });
  }
});

test('saved receipts require a selected project session, matching main run and successful complete tool', async () => {
  const session = { id: 's', projectId: 'p', title: 'Chosen', status: 'active' };
  const tool = {
    id: 'ok',
    runId: 'r',
    sessionId: 's',
    name: 'mcp__atelier__preview_subagent',
    status: 'succeeded',
    output: JSON.stringify(receipt),
    startedAt: '2026-01-01',
  };
  client.setQueryData(keys.bootstrap, {
    sessions: [session, { ...session, id: 'other', projectId: 'q', title: 'Foreign' }],
  });
  client.setQueryData(keys.snapshot('s'), {
    session,
    project,
    runs: [{ id: 'r', projectId: 'p', sessionId: 's' }],
    tools: [
      tool,
      ...[
        { status: 'failed' },
        { outputTruncated: true },
        { subagentId: 'sub' },
        { sessionId: 'other' },
        { runId: 'other' },
        { name: 'fake' },
        { output: '{}' },
      ].map((changes, i) => ({ ...tool, id: String(i), ...changes })),
    ],
  });
  await click('From chat');
  assert.doesNotMatch(document.body.textContent, /Foreign/);
  await click('Chosen');
  const matches = [...document.querySelectorAll('button')].filter((b) =>
    b.textContent.includes('audit.md'),
  );
  assert.equal(matches.length, 1);
  await act(async () => matches[0]?.click());
  assert.equal(control('Markdown source').value, markdown);
  assert.equal(writes().length, 0);
});
