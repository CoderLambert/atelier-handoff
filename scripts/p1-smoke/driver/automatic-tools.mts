/**
 * @file 验证安装态全工具自动化模式、模型切换与聊天网页链接分流。
 * @implementation 配置回环 MCP 审批工具，验证零审批卡片中断的浏览器/写文件/MCP 审计链、有序工具明细、模型与推理深度跟进回合及链接内外打开策略。
 * @updated 2026-12-29T21:13:00-06:00
 */
import assert from 'node:assert/strict';
import { access, lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DesktopBrowserBridge } from '#shared/desktop/browser.js';
import { array, browserAccess, positive, record, string, until } from '../contracts.mjs';
import {
  alternateModel,
  automaticAnswer,
  automaticFollowupAnswer,
  automaticFollowupPrompt,
  automaticMcpName,
  automaticMcpTool,
  automaticPrompt,
  automaticReceipt,
  automaticReceiptName,
  automaticToolCount,
  chatLinkLabel,
  chatLinkPath,
  model,
  type Fixtures,
} from '../fixtures.mjs';
import {
  api,
  appFetch,
  openBrowserPanel,
  root,
  type DriverContext,
  type Launch,
} from './runtime.mjs';

export async function automaticToolsSdk(
  run: Launch,
  fixture: Fixtures,
  projectId: string,
  ctx: DriverContext,
): Promise<void> {
  ctx.evidence.phase = 'automatic-tools-sdk';
  await ctx.save();
  const { page, directory } = run;
  const token = string((await api(page, '/api/bootstrap')).csrfToken);
  const route = `/api/projects/${projectId}/desktop-browser`;
  const initial = browserAccess(await api(page, route));
  assert.equal(
    initial.enabled,
    false,
    'Manual browser verification must finish by revoking access',
  );
  const enable = await appFetch(page, route, {
    method: 'PATCH',
    body: { enabled: true, revision: initial.revision },
    token,
  });
  assert.equal(enable.status, 200);
  const enabled = browserAccess(JSON.parse(enable.body) as unknown);
  assert.equal(enabled.enabled, true);
  const extensionRoute = `/api/projects/${projectId}/extensions`;
  const created = await appFetch(page, extensionRoute, {
    method: 'POST',
    body: {
      kind: 'mcp',
      name: automaticMcpName,
      enabled: true,
      autoUseInChat: true,
      transport: { type: 'http', url: `${fixture.siteUrl}/mcp` },
    },
    token,
  });
  assert.equal(created.status, 201);
  const extensionId = string(record(record(JSON.parse(created.body) as unknown).item).id);
  const discovery = await appFetch(page, `${extensionRoute}/${extensionId}/test`, {
    method: 'POST',
    body: {},
    token,
  });
  assert.equal(discovery.status, 200);
  const discovered = record(JSON.parse(discovery.body) as unknown);
  assert.equal(discovered.status, 'connected', 'Installed runtime must discover the loopback MCP');
  const extension = record(discovered.item);
  assert.deepEqual(extension.allowedTools, [], 'MCP discovery must not grant tools implicitly');
  assert.ok(array(extension.tools).some((value) => record(value).name === automaticMcpTool));
  // ProjectExtensions accepts grants only after the tool has been discovered.
  const grant = await appFetch(page, `${extensionRoute}/${extensionId}`, {
    method: 'PATCH',
    body: {
      version: extension.version,
      allowedTools: [{ name: automaticMcpTool, access: 'approval' }],
    },
    token,
  });
  assert.equal(grant.status, 200);
  const granted = record(record(JSON.parse(grant.body) as unknown).item);
  assert.deepEqual(granted.allowedTools, [{ name: automaticMcpTool, access: 'approval' }]);
  assert.equal(granted.enabled, true);
  assert.equal(granted.autoUseInChat, true);

  await page.getByRole('button', { name: '新建会话', exact: true }).click();
  // New-conversation draft creates sessions lazily on first send; create the
  // session through the same API and open its route for this automated run.
  const newSession = await appFetch(page, '/api/sessions', {
    method: 'POST',
    body: { projectId },
    token,
  });
  assert.equal(newSession.status, 201);
  const session = record(record(JSON.parse(newSession.body) as unknown).session);
  const sessionId = string(session.id);
  assert.equal(session.projectId, projectId);
  const sessionRoute = `/api/sessions/${sessionId}`;
  await page.goto(new URL(`/#/sessions/${sessionId}`, run.origin).href);
  const thread = page.locator(`.message-thread[data-session-id="${sessionId}"]`);
  await thread.waitFor({ state: 'visible' });
  const fullWindowBrowser = (await page.evaluate(() => innerWidth)) < 1120;
  if (!fullWindowBrowser) {
    await openBrowserPanel(page);
    await page.getByRole('button', { name: '人工接管', exact: true }).waitFor({ state: 'visible' });
  }
  const mode = page.getByRole('combobox', { name: '运行模式', exact: true });
  await mode.getByText('本机信任', { exact: true }).waitFor({ state: 'visible' });
  const file = join(directory, 'project', automaticReceiptName);
  assert.equal((await lstat(join(directory, 'project'))).isSymbolicLink(), false);
  assert.equal(automaticReceiptName.includes('/'), false, 'Receipt stays in the isolated project');
  await assert.rejects(access(file), { code: 'ENOENT' });
  await mode.click();
  await page.getByRole('option', { name: /全工具自动化/ }).click();
  await mode.getByText('全工具自动化', { exact: true }).waitFor({ state: 'visible' });
  await page.getByRole('textbox', { name: '继续对话', exact: true }).fill(automaticPrompt);
  const chat = await thread.evaluateHandle((element) => {
    const selectors = '.chat-approval';
    const violations: string[] = [];
    const inspect = (node: Node) => {
      if (!(node instanceof Element)) return;
      if (node.matches(selectors)) violations.push(node.className || node.tagName);
      for (const child of node.querySelectorAll(selectors))
        violations.push(child.className || child.tagName);
    };
    inspect(element);
    const observer = new MutationObserver((records) => {
      for (const mutation of records) {
        inspect(mutation.target);
        for (const node of mutation.addedNodes) inspect(node);
      }
    });
    observer.observe(element, { childList: true, subtree: true, attributes: true });
    return { observer, violations };
  });
  try {
    const [sent] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === `${sessionRoute}/messages`,
      ),
      page.getByRole('button', { name: '发送任务', exact: true }).click(),
    ]);
    assert.equal(sent.status(), 202);
    if (fullWindowBrowser) {
      // The full-window browser layout is modal; open it only while the run
      // needs the native view, then collapse it before further composer use.
      await openBrowserPanel(page);
      await page
        .getByRole('button', { name: '人工接管', exact: true })
        .waitFor({ state: 'visible' });
    }
    const submitted = record(sent.request().postDataJSON() as unknown);
    assert.equal(submitted.text, automaticPrompt);
    assert.equal(submitted.mode, 'edit');
    assert.equal(submitted.approvalMode, 'automatic');
    const accepted = record(record((await sent.json()) as unknown).run);
    const runId = string(accepted.id);
    assert.equal(accepted.sessionId, sessionId);
    assert.equal(accepted.mode, 'edit');
    assert.equal(accepted.approvalMode, 'automatic');
    assert.equal(accepted.browserRevision, enabled.revision);
    const state = await until(
      async () => {
        assert.deepEqual(
          fixture.evidence.errors,
          [],
          'Loopback automatic fixture must accept SDK requests',
        );
        const state = await api(page, sessionRoute);
        const runs = array(state.runs).map((value) => record(value));
        assert.equal(runs.length, 1, 'Automatic mode must start exactly one isolated run');
        const current = record(runs[0]);
        assert.equal(current.id, runId);
        assert.equal(current.mode, 'edit');
        assert.equal(current.approvalMode, 'automatic');
        assert.notEqual(
          current.status,
          'awaiting_permission',
          'Automatic tools cannot pause for approval',
        );
        for (const value of array(state.permissions))
          assert.notEqual(
            record(value).status,
            'pending',
            'Automatic permissions cannot be pending',
          );
        const requested = array(state.events).filter(
          (value) => record(value).type === 'permission.requested',
        );
        assert.equal(requested.length, 0, 'No transient approval request may be emitted');
        if (['failed', 'stopped', 'interrupted'].includes(string(current.status)))
          throw new Error(
            `Automatic SDK run ${string(current.status)}: ${JSON.stringify(current.error)}`,
          );
        return current.status === 'completed' ? state : undefined;
      },
      60_000,
      'automatic browser, file and MCP real packaged SDK round trip',
    );
    await thread.getByText(automaticAnswer, { exact: true }).waitFor({ state: 'visible' });
    await mode.getByText('全工具自动化', { exact: true }).waitFor({ state: 'visible' });
    const savedDraft = record(record(state.session).draft);
    assert.equal(savedDraft.mode, 'edit');
    assert.equal(savedDraft.approvalMode, 'automatic');
    assert.equal(await thread.locator('.chat-approval').count(), 0);
    assert.equal(await thread.locator('.assistant-message').count(), 1);
    assert.equal(await thread.locator('.user-message').count(), 1);
    const violations = await chat.evaluate(({ observer, violations }) => {
      observer.disconnect();
      return violations;
    });
    assert.deepEqual(violations, [], 'Automatic chat must never show a manual approval card');
    const permissions = array(state.permissions).map((value) => record(value));
    assert.equal(
      permissions.length,
      3,
      'Browser click, file write and approval MCP each leave an audit record',
    );
    assert.deepEqual(permissions.map((permission) => permission.kind).sort(), [
      'browser',
      'mcp',
      'write',
    ]);
    for (const permission of permissions) {
      assert.equal(permission.runId, runId);
      assert.equal(permission.sessionId, sessionId);
      assert.equal(permission.status, 'allowed');
      assert.equal(permission.decisionSource, 'automatic');
    }
    const writePermission = permissions.find((permission) => permission.kind === 'write');
    assert.equal(writePermission?.path, automaticReceiptName);
    assert.equal(writePermission?.before, null);
    assert.equal(writePermission?.after, automaticReceipt);
    const tools = array(state.tools).map((value) => record(value));
    assert.equal(tools.length, automaticToolCount);
    assert.equal(record(accepted.config).limitExecution, false);
    assert.ok(tools.every((tool) => tool.runId === runId && tool.status === 'succeeded'));
    for (const permission of permissions)
      assert.ok(
        tools.some(
          (tool) => tool.id === permission.toolCallId && tool.permissionId === permission.id,
        ),
      );
    const transcript = thread.locator(`.ordered-run[data-run-id="${runId}"]`);
    const shownTools = await until(
      async () => {
        const rows = await transcript
          .locator('[data-transcript-kind="tool"] > details[data-tool-id]')
          .evaluateAll((details) =>
            details.map((detail) => ({
              id: detail.getAttribute('data-tool-id'),
              order: Number(detail.parentElement?.getAttribute('data-transcript-order')),
              automaticallyApproved: detail.querySelector('.tool-detail__approval') !== null,
            })),
          );
        return rows.length === automaticToolCount ? rows : undefined;
      },
      10_000,
      'all automatic tools appear at their transcript positions',
    );
    const expectedTools = tools
      .map((tool) => ({
        id: string(tool.id),
        order: positive(tool.transcriptOrder, 'tool transcript position'),
        automaticallyApproved: permissions.some((permission) => permission.toolCallId === tool.id),
      }))
      .sort((left, right) => left.order - right.order);
    assert.deepEqual(
      shownTools,
      expectedTools,
      'Tool identity, order and approval badge match the audit trail',
    );
    const finalReply = transcript
      .locator('[data-transcript-kind="text"]')
      .filter({ hasText: automaticAnswer });
    const replyOrder = Number(await finalReply.getAttribute('data-transcript-order'));
    assert.ok(
      replyOrder > (expectedTools.at(-1)?.order ?? 0),
      'The final reply follows the tool calls',
    );
    assert.equal((await lstat(file)).isFile(), true);
    assert.equal(await readFile(file, 'utf8'), automaticReceipt);
    const native = run.browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url() === `${fixture.siteUrl}/browser-automatic`);
    assert.ok(
      native && native !== page,
      'Automatic browser action must reach a distinct native target',
    );
    assert.equal(await native.locator('body').getAttribute('data-agent-clicks'), '1');
    await native
      .getByText('Browser action completed', { exact: true })
      .waitFor({ state: 'visible' });
    assert.equal(fixture.evidence.automatic.requests, automaticToolCount + 1);
    assert.equal(fixture.evidence.automatic.clickResultReturned, true);
    assert.equal(fixture.evidence.automatic.writeResultReturned, true);
    assert.equal(fixture.evidence.automatic.mcpResultReturned, true);
    assert.equal(fixture.evidence.automatic.mcpCalls, 1);
    assert.equal(record(state.session).sdkMode, 'edit');
    assert.ok(string(record(state.session).sdkSessionId));
    if (fullWindowBrowser)
      await page.getByRole('button', { name: '收起浏览器面板', exact: true }).click();
    assert.equal(record(accepted.config).model, model);
    const modelSettings = page.getByRole('button', { name: '模型与推理深度', exact: true });
    const modelBounds = await modelSettings.boundingBox();
    const sendBounds = await page
      .getByRole('button', { name: '发送任务', exact: true })
      .boundingBox();
    assert.ok(
      modelBounds && sendBounds && Math.abs(modelBounds.y - sendBounds.y) < 6,
      'Model picker and send button share the compact toolbar',
    );
    await modelSettings.click();
    const picker = page.getByLabel('可用模型', { exact: true });
    await picker.waitFor({ state: 'visible' });
    await picker.getByRole('textbox', { name: '搜索模型…', exact: true }).fill(alternateModel);
    const modelOption = picker.getByRole('button', { name: /sdk-offline-alternate/ });
    await modelOption.waitFor({ state: 'visible' });
    await page.screenshot({ path: join(root, 'session-model-picker.png') });
    await modelOption.click();
    await picker.waitFor({ state: 'hidden' });
    await modelSettings.getByText(alternateModel, { exact: true }).waitFor({ state: 'visible' });
    await modelSettings.click();
    const effortButton = page.getByRole('combobox', { name: '选择推理深度', exact: true });
    await effortButton.click();
    await page.getByRole('option', { name: /^很高/u }).click();
    await effortButton.getByText('很高', { exact: true }).waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page
      .getByRole('textbox', { name: '继续对话', exact: true })
      .fill(automaticFollowupPrompt);
    const [followup] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === `${sessionRoute}/messages`,
      ),
      page.getByRole('button', { name: '发送任务', exact: true }).click(),
    ]);
    assert.equal(followup.status(), 202);
    const followupRun = record(record((await followup.json()) as unknown).run);
    assert.equal(followupRun.approvalMode, 'automatic');
    assert.equal(followupRun.maxSearchChargeFen, 0);
    assert.equal(record(followupRun.config).model, alternateModel);
    assert.equal(record(followupRun.config).effort, 'xhigh');
    await thread.getByText(automaticFollowupAnswer, { exact: true }).waitFor({ state: 'visible' });
    await mode.getByText('全工具自动化', { exact: true }).waitFor({ state: 'visible' });
    assert.equal(fixture.evidence.automatic.requests, automaticToolCount + 2);
    await mode.click();
    await page.getByRole('listbox').waitFor({ state: 'visible' });
    await page.screenshot({ path: join(root, 'session-mode-menu.png') });
    await page.keyboard.press('Escape');
    await page.screenshot({
      path: join(root, 'automatic-tools-completed.png'),
      mask: [page.locator('.history-meta')],
    });
    ctx.evidence.checks.automaticToolsSdk = {
      realSdk: true,
      transport: 'loopback SSE replacement',
      paidModelCalls: 0,
      sessionId,
      runId,
      composerOption: '全工具自动化',
      mode: accepted.mode,
      approvalMode: accepted.approvalMode,
      sessionSelectionPreserved: true,
      followupApprovalMode: followupRun.approvalMode,
      initialModel: model,
      followupModel: alternateModel,
      followupEffort: 'xhigh',
      pendingApprovals: 0,
      manualApprovalCardsObserved: violations.length,
      orderedToolDetails: shownTools.length,
      automaticApprovalBadges: shownTools.filter((tool) => tool.automaticallyApproved).length,
      permissions: permissions.map(({ id, kind, status, decisionSource }) => ({
        id,
        kind,
        status,
        decisionSource,
      })),
      file: {
        path: automaticReceiptName,
        bytes: Buffer.byteLength(automaticReceipt),
        verified: true,
      },
      clickCount: 1,
      ...fixture.evidence.automatic,
    };
  } finally {
    await chat.evaluate(({ observer }) => observer.disconnect()).catch(() => {});
    await chat.dispose();
  }
  const revoked = await appFetch(page, route, {
    method: 'PATCH',
    body: { enabled: false, revision: enabled.revision },
    token,
  });
  assert.equal(revoked.status, 200);
  assert.equal(browserAccess(JSON.parse(revoked.body) as unknown).enabled, false);
  const link = thread.getByRole('link', { name: chatLinkLabel, exact: true });
  const chooser = page.getByRole('dialog', { name: '打开网页链接', exact: true });
  const destination = `${fixture.siteUrl}${chatLinkPath}`;
  await link.click();
  await chooser.getByRole('button', { name: '在外部浏览器打开', exact: true }).waitFor();
  await page.screenshot({ path: join(root, 'chat-link-chooser.png') });
  await page.keyboard.press('Escape');
  await chooser.waitFor({ state: 'hidden' });
  await until(
    async () =>
      (await link.evaluate((element) => document.activeElement === element)) ? true : undefined,
    3000,
    'focus returned to the message link',
  );
  await link.press('Enter');
  await chooser.getByRole('button', { name: '在外部浏览器打开', exact: true }).click();
  await chooser.waitFor({ state: 'hidden' });
  const externalLog = join(root, 'chat-link-external.txt');
  const external = await until(
    () => readFile(externalLog, 'utf8').catch(() => undefined),
    5000,
    'system browser opener receives the message URL',
  );
  assert.equal(external.trim(), destination);
  assert.ok(
    !run.browser
      .contexts()
      .flatMap((context) => context.pages())
      .some((target) => target.url() === destination),
  );
  await link.click();
  await chooser.getByRole('button', { name: '在内置浏览器打开', exact: true }).click();
  await chooser.waitFor({ state: 'hidden' });
  const nativeTargets = run.browser.contexts().flatMap((context) => context.pages());
  assert.ok(nativeTargets.some((target) => target.url() === destination));
  assert.ok(
    nativeTargets.some((target) => target.url() === `${fixture.siteUrl}/browser-automatic`),
  );
  assert.equal(
    await page.getByRole('textbox', { name: '网页地址', exact: true }).inputValue(),
    destination,
  );
  const rejected = await page.evaluate(async (id) => {
    const bridge = (window as Window & { atelierDesktop?: DesktopBrowserBridge }).atelierDesktop;
    if (!bridge) return false;
    try {
      await bridge.command(id, 'open-external', 'file:///unavailable');
      return false;
    } catch {
      return true;
    }
  }, projectId);
  assert.equal(rejected, true);
  assert.equal(await readFile(externalLog, 'utf8'), external);
  await page.getByRole('button', { name: '收起浏览器面板', exact: true }).click();
  await page.getByRole('textbox', { name: '网页地址', exact: true }).waitFor({ state: 'hidden' });
  ctx.evidence.checks.chatWebLinks = {
    explicitChoice: true,
    keyboardAndFocus: true,
    externalSystemOpenerReceivedUrl: true,
    internalSeparateTab: true,
    protocolRejected: true,
  };
  await ctx.save();
}
