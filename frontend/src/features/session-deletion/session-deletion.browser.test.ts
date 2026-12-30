/**
 * @file 验证会话删除预览、二次确认、清理追踪与多窗口 SSE 同步流程。
 * @implementation 通过 Playwright component fixture、mock-api-router（含多窗口 SSE 频道）与 runtime-shell 在双页面窗口中覆盖删除预览、冲突重试、草稿保留、清理状态轮询与 SSE 同步。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';

const parent = '00000000-0000-4000-8000-000000000001';
const child = '00000000-0000-4000-8000-000000000002';
const next = '00000000-0000-4000-8000-000000000003';
const operationId = '00000000-0000-4000-8000-000000000004';
const version = 'a'.repeat(64);
const updatedVersion = 'b'.repeat(64);

const mainRoute = `/api/sessions/${parent}`;
const sideRoute = `${mainRoute}/side-chats/${child}`;
const statusRoute = `/api/session-deletions/${operationId}`;

test('deletion preview, explicit reconfirmation, cleanup tracking and SSE in two renderer windows', async ({
  context,
  page,
  mountBundle,
  apiRouter,
}) => {
  let block = true;
  let stale = true;
  let failedPreview = true;
  let childDeleted = false;
  let mainDeleted = false;
  let status = 'pending';
  const statuses = new Set<string>();
  const confirmations: { path: string; body: unknown }[] = [];
  const remoteErrors: string[] = [];

  await page.setViewportSize({ width: 1440, height: 900 });

  const sseChannel = apiRouter.sse(/^\/api\/events/);

  apiRouter
    .get('/api/bootstrap', () => {
      const makeSession = (id: string, title: string) => ({
        id,
        projectId: 'p',
        status: 'active',
        title,
        sdkSessionId: null,
        createdAt: '2026-11-30T00:00:00Z',
        updatedAt: '2026-11-30T00:00:00Z',
        draft: { text: '', contextPaths: [], attachmentIds: [], mode: 'edit' },
      });
      return {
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
      };
    })
    .get(`${mainRoute}/side-chats`, () => ({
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
    }))
    .all(/\/deletion-preview$/, (ctx) => {
      const side = ctx.url.pathname === `${sideRoute}/deletion-preview`;
      if (!side && failedPreview) {
        failedPreview = false;
        ctx.json({ error: { code: 'SERVER_BUSY' } }, 503);
        return;
      }
      ctx.json({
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
    })
    .delete(new RegExp(`^(${mainRoute}|${sideRoute})$`), (ctx) => {
      confirmations.push({ path: ctx.url.pathname, body: ctx.body });
      if (ctx.url.pathname === mainRoute && stale) {
        stale = false;
        ctx.json({ error: { code: 'SESSION_DELETION_CHANGED' } }, 409);
        return;
      }
      if (ctx.url.pathname === sideRoute) {
        ctx.json({ error: { code: 'SESSION_DELETION_BLOCKED' } }, 409);
        return;
      }
      mainDeleted = true;
      ctx.json(
        {
          operationId,
          rootSessionId: parent,
          sessionIds: [parent],
          state: 'pending',
        },
        202,
      );
    })
    .get(statusRoute, () => {
      statuses.add(status);
      return {
        operationId,
        rootSessionId: parent,
        sessionIds: [parent],
        state: status,
      };
    });

  const mounted = await mountBundle({
    bodyHtml: '<main id="app"></main>',
    onRequest: apiRouter.handler,
    entryCode: `
      import { useRef, useState } from 'react';
      import { SessionManagementController } from '@/app/session/management-controller';
      import { SideChatThreadSettings } from '@features/side-chat/side-chat-thread-settings';
      import { SessionDeletionStatusIndicator } from '@features/session-deletion/session-deletion-status-indicator';
      import { useSessionDeletionNavigation } from '@features/session-deletion/hooks/use-session-deletion-navigation';
      import { useListSideChats } from '@/use-query/side-chats/use-list-side-chats';
      import { useBootstrap } from '@/use-query/workspace/use-bootstrap';
      import { useWorkspaceEvents } from '@/use-query/workspace/use-workspace-events';
      import { readDraft, updateDraft } from '@/app/drafts';
      import { renderAtelierComponent } from '@/test-helpers/component-runtime-shell';
      const parent = '${parent}', child = '${child}';
      const locale = new URLSearchParams(location.search).get('lang') || 'en';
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
      await renderAtelierComponent(<App />, { locale });
    `,
  });

  const remote = await context.newPage();
  await remote.setViewportSize({ width: 1280, height: 800 });
  remote.on('pageerror', (err) => {
    remoteErrors.push(err.message);
  });

  try {
    await remote.goto(`${mounted.origin ?? ''}/?lang=zh-CN&child=1`);

    const openMain = page.getByRole('button', { name: 'Open main delete' });
    const mainDialog = page.getByRole('dialog', { name: 'Delete session' });
    const mainAction = mainDialog.getByRole('button', { name: 'Delete session' });
    const refresh = mainDialog.getByRole('button', { name: 'Refresh preview' });

    await openMain.click();
    await mainDialog.getByText('Could not load the deletion preview. Try again.').waitFor();
    expect(await mainAction.isDisabled()).toBe(true);
    expect(await page.locator(':focus').textContent()).toBe('Cancel');

    await refresh.click();
    await mainDialog.getByText('A run is still active').waitFor();
    for (const message of ['Links removed automatically', 'Daily report', 'Kept', 'Other impact']) {
      await mainDialog.getByText(message, { exact: true }).waitFor();
    }
    expect(await mainAction.isDisabled()).toBe(true);

    await page.keyboard.press('Escape');
    await mainDialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.textContent === 'Open main delete');
    expect(confirmations).toEqual([]);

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
    expect(confirmations.splice(0)).toEqual([{ path: sideRoute, body: { version } }]);
    expect(sseChannel.connectionCount()).toBe(2);

    childDeleted = true;
    sseChannel.pushRaw(
      `id: 1\ndata: ${JSON.stringify({ sessionId: '', type: 'session.deletion.accepted', payload: { sessionId: child, parentSessionId: parent } })}\n\n`,
    );
    await sideDialog.waitFor({ state: 'hidden' });
    await sideActions.waitFor({ state: 'hidden' });
    await remote.getByText(parent, { exact: true }).waitFor();
    expect(confirmations).toEqual([]);

    block = false;
    await page.evaluate(() => {
      Reflect.get(window, 'seedDraft')();
    });
    await openMain.click();
    await mainAction.click();
    await mainDialog
      .getByText('The deletion impact changed. Review the new preview before confirming again.')
      .waitFor();
    expect(await page.evaluate(() => Reflect.get(window, 'readDraft')())).toBe('draft still here');
    expect(confirmations).toEqual([{ path: mainRoute, body: { version } }]);

    await mainAction.click();
    await mainDialog.waitFor({ state: 'hidden' });
    await page.getByText(next, { exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.tagName === 'MAIN');
    expect(await page.evaluate(() => Reflect.get(window, 'readDraft')())).toBe('');
    expect(confirmations).toEqual([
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
    expect([...statuses]).toEqual(['pending', 'retrying', 'completed']);
    expect(remoteErrors).toEqual([]);
  } finally {
    await remote.close();
  }
});
