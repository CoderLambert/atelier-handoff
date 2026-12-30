/**
 * @file 验证会话删除预览、二次确认、清理追踪与多窗口 SSE 同步流程。
 * @implementation 覆盖删除状态缓存失效及浏览器端双窗口交互回归测试。
 * @updated 2026-12-26T11:50:00+08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { QueryClient } from '@tanstack/react-query';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import type { Bootstrap } from '@/api/types';
import { acceptSessionDeletionEvent } from './acceptance';
import { sessionDeletionKeys } from '@/use-query/session-deletions/keys';
import { sessionKeys } from '@/use-query/sessions/keys';
import { sideChatKeys } from '@/use-query/side-chats/keys';
import { keys } from '@/use-query/workspace/keys';

const parent = '00000000-0000-4000-8000-000000000001';
const child = '00000000-0000-4000-8000-000000000002';
const next = '00000000-0000-4000-8000-000000000003';
const operationId = '00000000-0000-4000-8000-000000000004';
const version = 'a'.repeat(64);
const updatedVersion = 'b'.repeat(64);

const mainRoute = `/api/sessions/${parent}`;
const sideRoute = `${mainRoute}/side-chats/${child}`;
const statusRoute = `/api/session-deletions/${operationId}`;
const root = fileURLToPath(new URL('../../../', import.meta.url));

test('deletion acceptance removes only affected snapshot, queue and side-chat data', async () => {
  const client = new QueryClient();
  const otherSnapshot = sessionKeys.snapshot(next);
  const parentList = sideChatKeys.list(parent);
  const otherList = sideChatKeys.list(next);
  const parentPreview = sessionDeletionKeys.preview(parent);
  const otherPreview = sessionDeletionKeys.preview(next);
  try {
    for (const id of [parent, child, next]) {
      client.setQueryData(sessionKeys.snapshot(id), { session: { id }, runs: [] });
      client.setQueryData(sessionKeys.messageQueue(id), { items: [] });
    }
    client.setQueryData(keys.bootstrap, {
      sessions: [{ id: parent }, { id: child }, { id: next }],
      runs: [{ sessionId: child }, { sessionId: next }],
      artifacts: [{ sessionId: child }, { sessionId: next }],
      workspaceLocation: `/sessions/${child}/trace`,
      workspaceLastSession: child,
    });
    client.setQueryData(parentPreview, { version, sessionIds: [parent, child], impacts: [] });
    client.setQueryData(otherPreview, { version, sessionIds: [next], impacts: [] });
    client.setQueryData(parentList, { threads: [{ sessionId: child }] });
    client.setQueryData(otherList, { threads: [] });
    client.setQueryData(['config'], { preserve: true });
    const obsolete = client
      .fetchQuery({
        queryKey: parentList,
        queryFn: ({ signal }) =>
          new Promise((resolve) => {
            signal.addEventListener('abort', () => resolve({ threads: [{ sessionId: child }] }));
          }),
      })
      .catch(() => undefined);

    // The accepted frame identifies the deleted member in the payload, not the top-level event.
    acceptSessionDeletionEvent(client, { sessionId: child, parentSessionId: parent });
    await obsolete;
    assert.equal(client.getQueryData(sessionKeys.snapshot(child)), undefined);
    assert.equal(client.getQueryData(sessionKeys.messageQueue(child)), undefined);
    assert.ok(client.getQueryData(otherSnapshot));
    assert.ok(client.getQueryData(sessionKeys.snapshot(parent)));
    assert.deepEqual(client.getQueryData(parentList), { threads: [] });
    assert.equal(client.getQueryState(parentList)?.isInvalidated, true);
    assert.equal(client.getQueryState(otherList)?.isInvalidated, false);
    assert.equal(client.getQueryState(parentPreview)?.isInvalidated, true);
    assert.equal(client.getQueryState(otherPreview)?.isInvalidated, false);
    assert.equal(client.getQueryState(['config'])?.isInvalidated, false);
    const cache = client.getQueryData<Bootstrap>(keys.bootstrap);
    assert.deepEqual(
      cache?.sessions.map(({ id }) => id),
      [parent, next],
    );
    assert.deepEqual(cache?.runs, [{ sessionId: next }]);
    assert.deepEqual(cache?.artifacts, [{ sessionId: next }]);
    assert.equal(cache?.workspaceLocation, undefined);
    assert.equal(cache?.workspaceLastSession, undefined);
  } finally {
    client.clear();
  }
});

const browserPath = [
  process.env.ATELIER_TEST_CHROMIUM,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].find((path) => path && existsSync(path));

test(
  'deletion preview, explicit reconfirmation, cleanup tracking and SSE in two renderer windows',
  { skip: !browserPath, timeout: 45_000 },
  async () => {
    const compiled = await build({
      absWorkingDir: root,
      stdin: {
        resolveDir: root,
        loader: 'tsx',
        contents: `
        import React, { useRef, useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
        import { SessionManagementController } from '@/app/session/management-controller';
        import { SideChatThreadSettings } from '@features/side-chat/side-chat-thread-settings';
        import { SessionDeletionStatusIndicator } from '@features/session-deletion/session-deletion-status-indicator';
        import { useSessionDeletionNavigation } from '@features/session-deletion/hooks/use-session-deletion-navigation';
        import { sideChatKeys } from '@/use-query/side-chats/keys';
        import { useListSideChats } from '@/use-query/side-chats/use-list-side-chats';
        import { useBootstrap } from '@/use-query/workspace/use-bootstrap';
        import { useWorkspaceEvents } from '@/use-query/workspace/use-workspace-events';
        import { readDraft, updateDraft } from '@/app/drafts';
        import { uiI18n } from '@/i18n';
        const parent = '${parent}', child = '${child}';
        const locale = new URLSearchParams(location.search).get('lang') || 'en';
        await uiI18n.changeLanguage(locale);
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        window.seedDraft = () => updateDraft(parent, { ...readDraft(parent), text: 'draft still here' });
        window.readDraft = () => readDraft(parent).text;
        function App() {
          const ready = useBootstrap();
          const list = useListSideChats(parent);
          const [request, setRequest] = useState();
          const [route, setRoute] = useState(new URLSearchParams(location.search).get('child') ? child : parent);
          const routeRef = useRef(route);
          const main = useRef(null);
          useSessionDeletionNavigation({
            getCurrentPath: () => '/sessions/' + routeRef.current,
            replaceSession: (id) => { routeRef.current = id; setRoute(id); },
            closeTarget: (ids) => setRequest((entry) => entry && ids.includes(entry.session.id) ? undefined : entry),
          });
          useWorkspaceEvents(ready.data?.cursor, route);
          const session = ready.data?.sessions.find(({id}) => id === parent);
          const thread = list.data?.threads[0];
          return <main ref={main} tabIndex={-1}>
            <output aria-label="path">{route}</output>
            {session && <button onClick={(e) => setRequest({type: 'delete', session, trigger: e.currentTarget})}>Open main delete</button>}
            {thread && <SideChatThreadSettings thread={thread} snapshot={{ workspace: undefined }} busy={true} onOpenSession={() => {}} onConfiguring={() => {}} getDeletionFallbackFocus={() => main.current}/>}
            <SessionManagementController request={request} onClose={() => setRequest(undefined)} onOpenSession={() => {}} getDeletionFallbackFocus={() => main.current}/>
            <SessionDeletionStatusIndicator />
          </main>;
        }
        createRoot(document.getElementById('app')).render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
      `,
      },
      tsconfig: `${root}/tsconfig.json`,
      alias: {
        '@atelier/markdown': `${root}/../packages/markdown/src/index.tsx`,
        '@atelier/markdown/style.css': `${root}/../packages/markdown/src/style.css`,
      },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'empty' },
    });
    const bundle = compiled.outputFiles[0]?.text;
    assert.ok(bundle);
    let block = true;
    let stale = true;
    let failedPreview = true;
    let childDeleted = false;
    let mainDeleted = false;
    let status = 'pending';
    const statuses = new Set<string>();
    const confirmations: { path: string; body: unknown }[] = [];
    const streams = new Set<ServerResponse>();
    const errors: string[] = [];
    const server = createServer((req, res) => {
      void (async () => {
        const path = req.url ?? '/';
        const json = (code: number, data: unknown) => {
          res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(data));
        };
        if (path.startsWith('/api/events')) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
          res.write(': connected\n\n');
          streams.add(res);
          res.on('close', () => streams.delete(res));
          return;
        }
        if (path === '/api/bootstrap') {
          const makeSession = (id: string, title: string) => ({
            id,
            projectId: 'p',
            status: 'active',
            title,
            sdkSessionId: null,
            createdAt: '2026-11-30T00:00:00Z',
            updatedAt: '2026-11-30T00:00:00Z',
            draft: {
              text: '',
              contextPaths: [],
              attachmentIds: [],
              mode: 'edit',
            },
          });
          return json(200, {
            csrfToken: 'fixture',
            cursor: 0,
            config: {
              gateway: 'http://127.0.0.1:8787',
              model: 'claude-sonnet-4-5',
              maxTurns: 20,
              timeoutMs: 120000,
            },
            capabilities: { commands: true, nativeExecution: true, sideChat: true },
            connection: { available: true, message: 'ready' },
            sessions: [
              ...(mainDeleted ? [] : [makeSession(parent, 'Project discussion')]),
              makeSession(next, 'Next session'),
            ],
            projects: [],
            runs: [],
            artifacts: [],
          });
        }
        if (path === `${mainRoute}/side-chats`)
          return json(200, {
            threads: childDeleted
              ? []
              : [
                  {
                    sessionId: child,
                    parentSessionId: parent,
                    projectId: 'p',
                    title: 'Scratch',
                    mode: 'discussion',
                    anchorMessageId: null,
                    createdAt: '2026-11-30T00:00:00Z',
                    contextState: 'none',
                  },
                ],
          });
        if (path.endsWith('/deletion-preview')) {
          const side = path === `${sideRoute}/deletion-preview`;
          if (!side && failedPreview) {
            failedPreview = false;
            return json(503, { error: { code: 'SERVER_BUSY' } });
          }
          return json(200, {
            version: side || stale ? version : updatedVersion,
            sessionIds: side ? [child] : [parent],
            impacts: side
              ? []
              : [
                  ...(block ? [{ kind: 'blocker', code: 'active_run', sessionId: parent }] : []),
                  {
                    kind: 'detach',
                    code: 'schedule_reselect',
                    sessionId: parent,
                    label: 'Daily report',
                  },
                  { kind: 'retain', code: 'fork_provenance', sessionId: parent, count: 2 },
                  { kind: 'delete', code: 'new_effect', sessionId: parent },
                ],
          });
        }
        if (req.method === 'DELETE' && (path === mainRoute || path === sideRoute)) {
          let raw = '';
          for await (const part of req) raw += String(part);
          confirmations.push({ path, body: JSON.parse(raw) });
          if (path === mainRoute && stale) {
            stale = false;
            return json(409, { error: { code: 'SESSION_DELETION_CHANGED' } });
          }
          if (path === sideRoute) return json(409, { error: { code: 'SESSION_DELETION_BLOCKED' } });
          mainDeleted = true;
          return json(202, {
            operationId,
            rootSessionId: parent,
            sessionIds: [parent],
            state: 'pending',
          });
        }
        if (path === statusRoute) {
          statuses.add(status);
          return json(200, {
            operationId,
            rootSessionId: parent,
            sessionIds: [parent],
            state: status,
          });
        }
        if (path === '/bundle.js') {
          res.writeHead(200, { 'Content-Type': 'text/javascript' });
          return void res.end(bundle);
        }
        if (path.startsWith('/api/')) return json(404, {});
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(
          '<!doctype html><meta charset="utf-8"><main id="app"></main><script type="module" src="/bundle.js"></script>',
        );
      })();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const browser = await chromium.launch({
      executablePath: browserPath,
      headless: true,
      args: ['--no-sandbox'],
    });
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const remote = await context.newPage();
      await remote.setViewportSize({ width: 1280, height: 800 });
      for (const window of [page, remote])
        window.on('pageerror', (err) => errors.push(err.message));
      const url = `http://127.0.0.1:${address.port}`;
      await page.goto(url);
      await remote.goto(`${url}/?lang=zh-CN&child=1`);
      const openMain = page.getByRole('button', { name: 'Open main delete' });
      const mainDialog = page.getByRole('dialog', { name: 'Delete session' });
      const mainAction = mainDialog.getByRole('button', { name: 'Delete session' });
      const refresh = mainDialog.getByRole('button', { name: 'Refresh preview' });
      await openMain.click();
      await mainDialog.getByText('Could not load the deletion preview. Try again.').waitFor();
      assert.ok(await mainAction.isDisabled());
      assert.equal(await page.locator(':focus').textContent(), 'Cancel');
      await refresh.click();
      await mainDialog.getByText('A run is still active').waitFor();
      for (const message of ['Links removed automatically', 'Daily report', 'Kept', 'Other impact'])
        await mainDialog.getByText(message, { exact: true }).waitFor();
      assert.ok(await mainAction.isDisabled());
      await page.keyboard.press('Escape');
      await mainDialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.textContent === 'Open main delete');
      assert.deepEqual(confirmations, []);

      const sideActions = remote.getByRole('button', { name: '侧边对话操作' });
      await sideActions.click();
      await remote.getByRole('menuitem', { name: '删除侧边对话' }).click();
      const sideDialog = remote.getByRole('dialog', { name: '删除侧边对话' });
      await sideDialog.getByText('没有额外的删除影响。').waitFor();
      await remote.keyboard.press('Escape');
      await sideDialog.waitFor({ state: 'hidden' });
      await remote.waitForFunction(
        () => document.activeElement?.getAttribute('aria-label') === '侧边对话操作',
      );
      await sideActions.click();
      await remote.getByRole('menuitem', { name: '删除侧边对话' }).click();
      await sideDialog.getByText('没有额外的删除影响。').waitFor();
      await sideDialog.getByRole('button', { name: '删除侧边对话' }).click();
      await sideDialog.getByText('删除暂时受阻。请根据新预览处理阻塞项。').waitFor();
      assert.deepEqual(confirmations.splice(0), [{ path: sideRoute, body: { version } }]);
      assert.equal(streams.size, 2);
      childDeleted = true;
      // Exercise the payload-only SSE contract, without optional operationId.
      for (const stream of streams)
        stream.write(
          `id: 1\ndata: ${JSON.stringify({ sessionId: '', type: 'session.deletion.accepted', payload: { sessionId: child, parentSessionId: parent } })}\n\n`,
        );
      await sideDialog.waitFor({ state: 'hidden' });
      await sideActions.waitFor({ state: 'hidden' });
      await remote.getByText(parent, { exact: true }).waitFor();
      assert.deepEqual(confirmations, []);

      block = false;
      await page.evaluate(() => {
        Reflect.get(window, 'seedDraft')();
      });
      await openMain.click();
      await mainAction.click();
      await mainDialog
        .getByText('The deletion impact changed. Review the new preview before confirming again.')
        .waitFor();
      assert.equal(
        await page.evaluate(() => Reflect.get(window, 'readDraft')()),
        'draft still here',
      );
      assert.deepEqual(confirmations, [{ path: mainRoute, body: { version } }]);
      await mainAction.click();
      await mainDialog.waitFor({ state: 'hidden' });
      await page.getByText(next, { exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.tagName === 'MAIN');
      assert.equal(await page.evaluate(() => Reflect.get(window, 'readDraft')()), '');
      assert.deepEqual(confirmations, [
        { path: mainRoute, body: { version } },
        { path: mainRoute, body: { version: updatedVersion } },
      ]);
      const activity = page.getByRole('button', { name: 'Session deletion activity' });
      await activity.click();
      await page
        .getByRole('dialog')
        .getByText('Deletion accepted. Cleaning up in the background.', { exact: true })
        .waitFor();
      status = 'retrying';
      await page
        .getByRole('dialog')
        .getByText('Deletion accepted. Cleanup hit a problem and will retry automatically.', {
          exact: true,
        })
        .waitFor();
      status = 'completed';
      await page
        .getByRole('dialog')
        .getByText('Session cleanup complete.', { exact: true })
        .waitFor();
      await page.reload();
      await activity.click();
      await page
        .getByRole('dialog')
        .getByText('Session cleanup complete.', { exact: true })
        .waitFor();
      assert.deepEqual([...statuses], ['pending', 'retrying', 'completed']);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      for (const stream of streams) stream.end();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
