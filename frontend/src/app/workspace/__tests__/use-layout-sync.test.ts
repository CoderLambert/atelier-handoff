/**
 * @file 验证工作台布局保存失败回退、成功确认与连续编辑的覆盖隔离。
 * @implementation 在 happy-dom 中挂载真实布局与折叠 Hook、QueryClient，通过可控 fetch 回执核对渲染宽度、错误通知和后续 PATCH 请求体。
 * @updated 2027-01-01T19:45:00+08:00
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act, createElement, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  initialWorkspaceLayout,
  workspaceLayoutSchema,
  type WorkspaceLayout,
} from '@shared/workspace/workspace-layout';
import { getTranslator } from '@/i18n';
import { workspaceLayoutKey } from '@/use-query/settings/use-workspace-layout';
import { useWorkspaceLayoutSync } from '../use-layout-sync';
import { useSoftCollapse } from '../use-soft-collapse';

const saved = { ...initialWorkspaceLayout, recent: { left: 232, right: 700 } };
const resized = (left: number) => ({ ...saved, recent: { ...saved.recent, left } });

async function mountLayout(t: TestContext) {
  const dom = new Window();
  const globals = { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true };
  const originals = Object.keys(globals).map((key) => ({
    key,
    descriptor: Object.getOwnPropertyDescriptor(globalThis, key),
  }));
  Object.assign(globalThis, globals);
  const container = document.createElement('div');
  const root = createRoot(container);
  const client = new QueryClient();
  client.setQueryData(workspaceLayoutKey, saved);
  t.after(async () => {
    await act(async () => root.unmount());
    client.clear();
    for (const { key, descriptor } of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    await dom.happyDOM.close();
  });

  const requests: { body: WorkspaceLayout; respond: (response: Response) => void }[] = [];
  t.mock.method(globalThis, 'fetch', (url: unknown, init?: RequestInit) => {
    if (url === '/api/bootstrap') return Promise.resolve(Response.json({ csrfToken: 'test' }));
    assert.equal(url, '/api/settings/workspace-layout');
    assert.equal(init?.method, 'PATCH');
    assert.ok(typeof init?.body === 'string');
    const body = workspaceLayoutSchema.parse(JSON.parse(init.body));
    return new Promise<Response>((respond) => requests.push({ body, respond }));
  });

  const notices: string[] = [];
  const onError = (message: string) => notices.push(message);
  let resize: (left: number) => void;
  let collapse: () => void;
  function Probe() {
    const { layout, changeLayout } = useWorkspaceLayoutSync(onError);
    const { toggleLeft } = useSoftCollapse({
      width: 1920,
      viewIsChat: true,
      rightDockedOpen: false,
      layout,
      changeLayout,
    });
    useLayoutEffect(() => {
      resize = (left) => changeLayout(resized(left));
      collapse = toggleLeft;
    }, [changeLayout, toggleLeft]);
    return createElement('output', null, layout.recent.left);
  }
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client }, createElement(Probe))),
  );
  assert.equal(container.textContent, '232');
  return {
    notices,
    width: () => Number(container.textContent),
    resize: (left: number) => act(async () => resize(left)),
    collapse: () => act(async () => collapse()),
    async reply(response: Response) {
      const request = requests.shift();
      assert.ok(request, 'expected a pending layout PATCH');
      await act(async () => request.respond(response));
      return request.body;
    },
  };
}

test('failed resize restores 232 and a subsequent collapse submits only the collapse change', async (t) => {
  const view = await mountLayout(t);
  await view.resize(314);
  assert.equal(view.width(), 314);
  assert.deepEqual(await view.reply(Response.json({}, { status: 500 })), resized(314));
  assert.deepEqual(view.notices, [getTranslator('workbench')('layout.saveFailed')]);
  const restoredWidth = view.width();
  await view.collapse();
  const collapsed = { ...saved, collapsed: true };
  const submitted = await view.reply(Response.json(collapsed));
  assert.deepEqual({ restoredWidth, submitted }, { restoredWidth: 232, submitted: collapsed });
});

test('successful resize releases the override and displays the server result', async (t) => {
  const view = await mountLayout(t);
  await view.resize(314);
  await view.reply(Response.json(resized(310)));
  assert.equal(view.width(), 310);
  assert.deepEqual(view.notices, []);
});

test('an older failed save does not clear a newer pending resize', async (t) => {
  const view = await mountLayout(t);
  await view.resize(314);
  await view.resize(356);
  assert.deepEqual(await view.reply(Response.json({}, { status: 500 })), resized(314));
  assert.equal(view.width(), 356);
  assert.deepEqual(await view.reply(Response.json(resized(356))), resized(356));
  assert.equal(view.width(), 356);
});
