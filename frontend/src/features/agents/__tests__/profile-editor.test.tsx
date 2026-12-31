/**
 * @file 验证项目智能体编辑器逐版授权自动委派。
 * @implementation 在 happy-dom 挂载编辑器，替换 HTTP 检查导入、手动勾选、编辑失效和新版本提交。
 * @updated 2026-12-31T23:16:00+08:00
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Window } from 'happy-dom';
import { act } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AgentCard } from '@shared/agents';

const dom = new Window({ url: 'http://localhost/' });
const originalFetch = globalThis.fetch;
const card: AgentCard = {
  id: 'a',
  projectId: 'p',
  revisionId: 'first',
  version: 1,
  archived: false,
  issues: [],
  config: {
    name: 'Audit',
    description: 'Check compatibility',
    instructions: 'Report findings.',
    mode: 'readonly',
    capabilities: ['read'],
    starters: [],
    skills: [],
    mcp: [],
    allowAutoDelegate: true,
  },
};

before(() => {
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
});
after(() => {
  globalThis.fetch = originalFetch;
  dom.close();
});

for (const editing of [false, true]) {
  test(
    editing
      ? 'a published opt-in does not carry over to a new revision'
      : 'imported consent is ignored; only the final manual choice is submitted',
    async (t) => {
      const { createRoot } = await import('react-dom/client');
      const { AgentEditor } = await import('../editor');
      const { uiI18n } = await import('@/i18n');
      await uiI18n.changeLanguage(editing ? 'zh-CN' : 'en');
      const root = createRoot(document.body.appendChild(document.createElement('div')));
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      t.after(() => {
        act(() => root.unmount());
        client.clear();
        document.body.replaceChildren();
      });
      const writes: unknown[] = [];
      globalThis.fetch = async (input, init) => {
        if (String(input) === '/api/bootstrap') return Response.json({ csrfToken: 'test' });
        if (typeof init?.body === 'string') {
          writes.push(JSON.parse(init.body));
          return Response.json({ agent: card });
        }
        return Response.json({ items: String(input).endsWith('/agents') ? [card] : [] });
      };
      await act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <AgentEditor
              projectId="p"
              projectName="Test"
              initialItem={editing ? card : undefined}
              initialDraft={editing ? undefined : card.config}
              onClose={() => {}}
              onSaved={() => {}}
            />
          </QueryClientProvider>,
        ),
      );
      await act(async () => {
        await delay(10);
      });
      const checkbox = document.querySelector<HTMLButtonElement>(
        '[role="checkbox"][aria-describedby]',
      );
      assert.ok(checkbox);
      assert.match(document.body.textContent, editing ? /模型上下文/ : /model context/);
      assert.equal(checkbox.getAttribute('aria-checked'), 'false');
      if (!editing) {
        const read = document.querySelector<HTMLButtonElement>(
          '.agent-capability-grid [role="checkbox"]',
        );
        assert.ok(read);
        await act(async () => checkbox.click());
        assert.equal(checkbox.getAttribute('aria-checked'), 'true');
        await act(async () => read.click());
        assert.equal(checkbox.disabled, true);
        await act(async () => read.click());
        assert.equal(checkbox.disabled, false);
        assert.equal(checkbox.getAttribute('aria-checked'), 'false');
        await act(async () => checkbox.click());
      }
      const submit = document.querySelector<HTMLButtonElement>('button[type="submit"]');
      assert.ok(submit && !submit.disabled);
      await act(async () => submit.click());
      assert.deepEqual(writes, [
        editing
          ? {
              baseRevisionId: card.revisionId,
              config: { ...card.config, allowAutoDelegate: false },
            }
          : card.config,
      ]);
    },
  );
}
