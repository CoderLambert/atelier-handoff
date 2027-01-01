/**
 * @file 通过真实工作台和 Monaco 验证诊断交接及手动修复。
 * @implementation 从目标会话选择、预览、单次允许到保存和重启复查，联查 GUI、投递体、运行详情与磁盘摘要。
 * @updated 2027-01-01T10:00:51+08:00
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import { z } from 'zod';
import { interopCreatedSchema } from '#shared/sessions/interop/http.js';
import { diagnosticHandoffSchema } from '#shared/sessions/interop/diagnostic-handoff.js';
import { checkDiagnostics, checkDelivery } from '#e2e/interop/diagnostics.js';
import { sleepAbortable } from '#shared/utils/async.js';
import { api } from '../harness.mjs';
type Options = { path: string; artifacts: string; requests: string[] };
type Ids = { sessionId: string; projectId: string };
const draft = 'IA19 retain this private draft';
const broken = 'export const value: number = "bad";\n';
const fixed = 'export const value: number = 42;\n';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const composer = (page: Page) =>
  page.locator('[role="textbox"][contenteditable="true"]:visible').first();
const button = (page: Page, name: RegExp) => page.getByRole('button', { name });
const capture = (page: Page, options: Options, name: string) =>
  page.screenshot({ path: join(options.artifacts, name + '.png') });
const receipt = z.object({ run: z.object({ id: z.string(), sessionId: z.string() }) });
async function settle(
  page: Page,
  options: Options,
  ids: Ids,
  id: string,
  stage: 'broken' | 'fixed',
) {
  const pending = button(page, /查看并审批|Review and approve/u);
  await pending.click();
  const approval = page.getByRole('dialog').filter({ hasText: 'atelier: lsp_diagnostics' });
  const allow = approval.getByRole('button', { name: /^(允许本次操作|Allow this action)$/u });
  await allow.waitFor();
  assert.ok((await approval.innerText()).includes('{"path":"file.ts","waitMs":10000}'));
  const before = z
    .object({ tools: z.array(z.object({ name: z.string() })) })
    .parse(await api(page, 'runs/' + id));
  assert.ok(!before.tools.some((tool) => tool.name === 'mcp__atelier__lsp_diagnostics'));
  await capture(page, options, stage + '-approval');
  const expected = stage === 'broken' ? 1 : 3;
  assert.equal(options.requests.length, expected);
  const command = options.requests[expected - 1];
  assert.ok(command && !command.includes(draft));
  if (stage === 'broken') {
    assert.ok(command.includes('2322') && !command.includes('export const value'));
  }
  if (stage === 'fixed')
    assert.ok(command.includes('Please recheck file.ts with lsp_diagnostics.'));
  const start = performance.now();
  await allow.click();
  await page
    .getByText(stage === 'broken' ? 'Initial result received' : 'Recheck result received', {
      exact: false,
    })
    .first()
    .waitFor();
  const result = z.object({
    run: receipt.shape.run.extend({ status: z.string() }),
    tools: z.array(z.unknown()),
  });
  const current = async () => result.parse(await api(page, 'runs/' + id));
  let run = await current();
  while (run.run.status === 'running' && performance.now() - start < 15000) {
    await sleepAbortable(100);
    run = await current();
  }
  assert.equal(run.run.status, 'completed');
  assert.equal(run.run.sessionId, ids.sessionId);
  assert.equal(options.requests.length, expected + 1);

  assert.ok(
    options.requests.every(
      (request) => !request.includes('export const value') && !request.includes(draft),
    ),
  );
  const providerRequest = options.requests[expected];
  assert.ok(providerRequest);
  const callId = 'call_' + expected;
  checkDelivery(providerRequest, callId, run.tools);
  const report = checkDiagnostics(
    run.tools,
    {
      projectId: ids.projectId,
      freshness: 'stale',
      contentVersion: hash(stage === 'broken' ? broken : fixed),
    },
    stage,
  );
  console.log({
    stage,
    callId,
    matchedProviderReceipt: true,
    ...report,
    approvalToResultMs: Math.round(performance.now() - start),
  });
  const dismiss = page
    .getByRole('dialog')
    .getByRole('button', { name: /^关闭$|^Close$/u })
    .first();
  if (await dismiss.isVisible()) await dismiss.click();
  await capture(page, options, stage + '-result');
}
function checkBuild(path: string, stage: 'broken' | 'fixed') {
  const compiler = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('bin/tsc', import.meta.resolve('typescript/package.json'))),
      '--noEmit',
      '--pretty',
      'false',
    ],
    {
      cwd: path,
      env: { PATH: '/usr/bin:/bin', HOME: join(dirname(path), 'home') },
      encoding: 'utf8',
      timeout: 20000,
    },
  );
  console.log({ compiler: stage, status: compiler.status, diagnostic: compiler.stdout.trim() });
  assert.equal(compiler.status, stage === 'broken' ? 2 : 0, compiler.stderr);
  if (stage === 'broken') assert.match(compiler.stdout, /file.ts\(1,14\): error TS2322:/u);
  else assert.equal(compiler.stdout, '');
}
export async function handoff(page: Page, options: Options, plugin: string) {
  const { path } = options;
  const file = join(path, 'file.ts');
  assert.equal(await readFile(file, 'utf8'), broken);
  checkBuild(path, 'broken');
  const {
    project: { id: projectId },
  } = z
    .object({ project: z.object({ id: z.string() }) })
    .parse(await api(page, 'projects', { path }));
  const { target: original } = interopCreatedSchema.parse(
    await api(page, 'interop/sessions', { projectId, engine: 'claude' }),
  );
  const source = 'local:' + plugin;
  const preview = z
    .object({
      packageDigest: z.string(),
      manifest: z.object({
        id: z.literal('community.code-explorer-ide'),
        version: z.string(),
        permissions: z.array(z.string()),
      }),
    })
    .parse(await api(page, 'plugins/external/preview', { source }));
  console.log({
    plugin: preview.manifest.id,
    version: preview.manifest.version,
    digest: preview.packageDigest,
  });
  await api(page, 'settings/plugins', { allowTrustedHostPlugins: true });
  await api(page, 'plugins/external/install', {
    source,
    expectedDigest: preview.packageDigest,
    grantedPermissions: preview.manifest.permissions,
    confirmPermissions: true,
    confirmTrustedHost: true,
  });
  await page.goto(new URL(page.url()).origin + '/#/sessions/' + original.sessionId, {
    waitUntil: 'domcontentloaded',
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const picker = button(page, /Session engine and collaboration|会话引擎与协作/u);
  await picker.click();
  await page.getByRole('tab', { name: /^New session$|^新建会话$/u }).click();
  await page.getByRole('radio', { name: 'Codex' }).click();
  const start = button(page, /Create and open|创建并打开/u);
  await start.click({ trial: true });
  await capture(page, options, 'selector');
  const created = page.waitForResponse(
    (r) => r.url().endsWith('interop/sessions') && r.status() === 201,
  );
  await start.click();
  const { target } = interopCreatedSchema.parse(await (await created).json());
  assert.equal(target.engine, 'codex');
  const { sessionId } = target;
  assert.notEqual(original.sessionId, sessionId);
  assert.equal(target.scope.projectId, projectId);
  await page.waitForURL('**/#/sessions/' + sessionId);
  await picker.waitFor({ state: 'visible' });
  await composer(page).click();
  await page.keyboard.insertText(draft);
  await composer(page).filter({ hasText: draft }).waitFor();
  await page.locator('button.wb-topbar-capsule').first().click();
  const opened = performance.now();
  await page
    .locator('.ce-tree-row,[role="treeitem"]')
    .filter({ hasText: 'file.ts' })
    .first()
    .click();
  const editor = page.locator('.monaco-editor:visible').first();
  const marker = editor.locator('.squiggly-error').first();
  await marker.waitFor({ timeout: 25000 });
  console.log({ markerMs: Math.round(performance.now() - opened) });
  await marker.click({ force: true });
  await page.keyboard.press('Control+.');
  await page
    .getByText(/直接发给 AI 修复此错误|Send to AI to fix this issue/u)
    .first()
    .click();
  const dialog = page.getByRole('dialog').filter({ hasText: /Send diagnostic|发送诊断/u });
  const send = dialog.getByRole('button', { name: /^发送$|^Send$/u });
  await send.click({ trial: true });
  assert.match(await dialog.innerText(), /typescript 2322/u);
  assert.equal(await dialog.getByRole('checkbox').isChecked(), false);
  assert.equal(options.requests.length, 0);
  await capture(page, options, 'handoff');
  const received = page.waitForResponse(
    (r) => r.url().endsWith('interop/diagnostic-handoff') && r.request().method() === 'POST',
  );
  await send.click();
  const response = await received;
  const body = diagnosticHandoffSchema.parse(response.request().postDataJSON());
  assert.equal(body.snippet, undefined);
  assert.equal(body.contentVersion, hash(broken));
  assert.equal(body.target.scope.projectId, projectId);
  console.log({
    engine: body.target.engine,
    code: body.diagnostic.code,
    attached: body.snippet !== undefined,
  });
  assert.equal(String(body.diagnostic.code), '2322');
  assert.equal(body.diagnostic.path, 'file.ts');
  assert.equal(body.target.sessionId, sessionId);
  assert.equal(body.target.engine, 'codex');
  const { run } = receipt.parse(await response.json());
  assert.equal(run.sessionId, sessionId);
  await dialog
    .getByRole('button', { name: /^关闭$|^Close$/u })
    .first()
    .click();
  await settle(page, options, { projectId, sessionId }, run.id, 'broken');
  assert.equal(await composer(page).innerText(), draft);
  assert.equal(await readFile(file, 'utf8'), broken);
  await marker.click({ force: true });
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(fixed);
  const save = performance.now();
  await page.keyboard.press('Control+s');
  await marker.waitFor({ state: 'hidden' });
  while ((await readFile(file, 'utf8')) !== fixed && performance.now() - save < 10000)
    await sleepAbortable(100);
  assert.equal(await readFile(file, 'utf8'), fixed);
  console.log({ saveMs: Math.round(performance.now() - save) });
  checkBuild(path, 'fixed');
  await capture(page, options, 'saved');
  return { sessionId, projectId };
}
export async function recheck(page: Page, options: Options, ids: Ids) {
  await page.goto(new URL(page.url()).origin + '/#/sessions/' + ids.sessionId, {
    waitUntil: 'domcontentloaded',
  });
  await page.getByText('Initial result received', { exact: false }).first().waitFor();
  await composer(page).filter({ hasText: draft }).waitFor();
  assert.equal(await composer(page).innerText(), draft);
  assert.equal(options.requests.length, 2);
  console.log({
    restoredDraftBytes: Buffer.byteLength(draft),
    replayedRequests: options.requests.length - 2,
  });
  await capture(page, options, 'restored');
  await composer(page).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('Please recheck file.ts with lsp_diagnostics.');
  const received = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      r.url().endsWith('sessions/' + ids.sessionId + '/messages'),
  );
  await page.keyboard.press('Enter');
  const { run } = receipt.parse(await (await received).json());
  assert.equal(run.sessionId, ids.sessionId);
  await settle(page, options, ids, run.id, 'fixed');
  const runs = z
    .object({ total: z.literal(2), items: z.array(receipt.shape.run).length(2) })
    .parse(await api(page, 'runs?projectId=' + ids.projectId));
  assert.ok(runs.items.every((item) => item.sessionId === ids.sessionId));
  assert.equal(await readFile(join(options.path, 'file.ts'), 'utf8'), fixed);
  console.log({
    runs: runs.total,
    targets: new Set(runs.items.map((item) => item.sessionId)).size,
  });
}
