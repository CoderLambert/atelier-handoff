/**
 * @file 验证 Git 快速提交弹窗与非阻塞 AI 自动生成提交的双语交互（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture、mock-api-router（含 defer 竞态/取消门闩）与 runtime-shell 挂载 GitFilesView，覆盖拆分按钮、未暂存切换、留空自动生成进度与取消及失败保留草稿。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';

const ENTRY_CODE = `
  import { GitFilesView } from '@features/git/views';
  import { uiI18n } from '@/i18n';
  import { renderAtelierComponent } from '@/test-helpers/component-runtime-shell';

  const toasts = [];
  const tree = {
    id: '11111111-1111-4111-8111-111111111111',
    path: '/tmp/repo',
    branch: 'feat/builtin-anthropic-bridge',
    head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    scope: 'project',
    state: 'ready',
    locked: false,
  };

  window.fixture = {
    toasts,
    language: (value) => uiI18n.changeLanguage(value),
  };

  await renderAtelierComponent(
    <GitFilesView
      projectId="project-1"
      tree={tree}
      onOpenFile={() => {}}
      busy={false}
      onBusy={() => {}}
      showToast={(message, type, stderr) => {
        toasts.push({ message, type: type ?? 'success', stderr: stderr ?? '' });
      }}
    />,
  );
`;

test('GitFilesView quick AI commit supports include-unstaged toggle, empty-message background auto-commit, cancel, and draft retention', async ({
  page,
  mountBundle,
  apiRouter,
}) => {
  let failNextCommit = false;
  const version = 'b'.repeat(64);
  const oid = 'c'.repeat(40);
  const draftPayload = (generated: boolean) => ({
    version,
    branch: 'feat/builtin-anthropic-bridge',
    files: [{ path: 'a.ts', added: 953, removed: 24 }],
    fileCount: 2,
    added: 953,
    removed: 24,
    suggestion: generated ? { title: 'feat: auto generated commit', body: '' } : null,
    partial: false,
  });

  apiRouter
    .get('/api/bootstrap', { csrfToken: 'fixture' })
    .get(/\/status$/, {
      files: [
        { path: 'a.ts', index: '.', worktree: 'M', kind: 'tracked' },
        { path: 'b.ts', index: '?', worktree: '?', kind: 'untracked' },
      ],
      ignored: [],
      rebuildable: [],
    })
    .get(/\/commit-plan-pending$/, { items: [] })
    .get(/\/diff$/, { text: '+hello\n', binary: false })
    .get(/\/commit-summary$/, {
      branch: 'feat/builtin-anthropic-bridge',
      staged: { fileCount: 0, added: 0, removed: 0 },
      all: { fileCount: 2, added: 953, removed: 24 },
    });

  const heldGenerateDraft = apiRouter.defer('POST', /\/commit-draft$/, {
    predicate: (ctx) => Boolean(ctx.body.generate),
    defaultPayload: draftPayload(true),
  });

  apiRouter
    .post(/\/commit-draft$/, () => draftPayload(false))
    .post(/\/commit$/, (ctx) => {
      if (failNextCommit) {
        failNextCommit = false;
        ctx.json({ error: { code: 'GIT_COMMIT_IDENTITY', message: 'No ident' } }, 409);
        return;
      }
      ctx.json({ oid }, 201);
    });

  await mountBundle({
    entryCode: ENTRY_CODE,
    onRequest: apiRouter.handler,
  });

  await page.waitForFunction(() => Boolean((window as { fixture?: unknown }).fixture));

  // 1. 中文环境：点击 AI 提交打开快速提交弹窗
  await page.evaluate(() =>
    (window as unknown as { fixture: { language: (v: string) => Promise<void> } }).fixture.language(
      'zh-CN',
    ),
  );
  await page.getByRole('button', { name: 'AI 提交' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('feat/builtin-anthropic-bridge');
  await expect(dialog).toContainText('+953');
  await expect(dialog).toContainText('24');

  const checkbox = dialog.getByRole('checkbox', { name: '包含未暂存的改动' });
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  await expect(dialog.getByRole('button', { name: '提交' })).toBeDisabled();
  await checkbox.check();
  await expect(dialog.getByRole('button', { name: '提交' })).toBeEnabled();

  // 2. 留空按 Enter：弹窗立即关闭，工具栏显示非阻塞「正在生成提交信息…」，支持中途取消
  await dialog.getByRole('textbox').press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '正在生成提交信息…' })).toBeVisible();

  await page.getByRole('button', { name: '更多提交方式' }).click();
  await page.getByRole('menuitem', { name: '取消生成提交信息' }).click();
  await expect(page.getByRole('button', { name: 'AI 提交' })).toBeVisible();
  await heldGenerateDraft.waitForAbort();

  // 3. 英文环境：留空提交并在后台完成 AI 生成与自动提交
  await page.evaluate(() =>
    (window as unknown as { fixture: { language: (v: string) => Promise<void> } }).fixture.language(
      'en',
    ),
  );
  await page.getByRole('button', { name: 'AI commit' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Commit' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Generating commit message…' })).toBeVisible();

  await heldGenerateDraft.waitForRequest();
  heldGenerateDraft.release();
  await expect(page.getByRole('button', { name: 'AI commit' })).toBeVisible();

  const commitCalls = apiRouter.requests({ method: 'POST', path: /\/commit$/ });
  expect(commitCalls).toHaveLength(1);
  expect(commitCalls[0]?.body).toEqual({
    title: 'feat: auto generated commit',
    body: '',
    version,
    includeUnstaged: true,
  });

  // 4. 手写提交失败时保留用户输入
  failNextCommit = true;
  await page.getByRole('button', { name: 'AI commit' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox').fill('fix: keep user draft');
  await dialog.getByRole('button', { name: 'Commit' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'AI commit' })).toBeVisible();

  await page.getByRole('button', { name: 'AI commit' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue('fix: keep user draft');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  // 5. 下拉菜单仍可进入多提交计划与手动提交
  await page.getByRole('button', { name: 'More commit options' }).click();
  await expect(page.getByRole('menuitem', { name: 'AI commit plan…' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Manual commit…' })).toBeVisible();
  await page.keyboard.press('Escape');

  const toasts = await page.evaluate(
    () =>
      (
        window as unknown as {
          fixture: { toasts: Array<{ message: string; type: string }> };
        }
      ).fixture.toasts,
  );
  expect(toasts[0]?.type).toBe('success');
  expect(toasts[0]?.message).toContain('feat: auto generated commit');
  expect(toasts[1]?.type).toBe('error');
  expect(apiRouter.requests({ method: 'POST', path: /\/commit-draft$/ })).toHaveLength(3);
});
