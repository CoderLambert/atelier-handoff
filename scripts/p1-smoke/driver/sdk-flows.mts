/**
 * @file 验证安装态 SDK 的消息队列、实时插入与大文档附件读取流程。
 * @implementation 覆盖 FIFO 队列与撤回、流式回复期间立即插入同 Run 完成，以及 >20MiB Excel 附件的原件下载哈希校验与 SDK Read 读取。
 * @updated 2026-12-29T21:13:00-06:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import XLSX from 'xlsx';
import { array, record, until } from '../contracts.mjs';
import {
  documentAnswer,
  documentPrompt,
  liveAnswer,
  liveInitial,
  liveInserted,
  queueAnswers,
  queuePrompts,
  queueWithdrawn,
  type Fixtures,
} from '../fixtures.mjs';
import { api, root, type DriverContext, type Launch } from './runtime.mjs';

export async function messageQueueSdk(
  run: Launch,
  fixture: Fixtures,
  sessionId: string,
  ctx: DriverContext,
) {
  ctx.evidence.phase = 'session-message-queue';
  await ctx.save();
  const { page } = run;
  const input = page.getByRole('textbox', { name: '继续对话', exact: true });
  await input.fill(queuePrompts[0]);
  await input.press('Enter');
  await until(
    async () => fixture.evidence.queueRequests[0],
    10_000,
    'First turn is holding the model response',
  );
  const queue = page.getByRole('region', { name: '待处理消息', exact: true });
  try {
    for (const [index, prompt] of [...queuePrompts.slice(1), queueWithdrawn].entries()) {
      await input.fill(prompt);
      const enqueue = page.getByRole('button', { name: '加入队列', exact: true });
      await until(
        async () => (await enqueue.isEnabled()) || undefined,
        5000,
        'Composer is ready to enqueue',
      );
      await input.press('Enter');
      await queue
        .getByText(`待处理消息 · ${index + 1}`, { exact: false })
        .waitFor({ state: 'visible' });
    }
    assert.deepEqual(fixture.evidence.queueRequests, [queuePrompts[0]]);
    await queue.getByRole('button', { name: '撤回消息 3', exact: true }).click();
    await queue.getByText(`待处理消息 · 2`, { exact: false }).waitFor({ state: 'visible' });
    await queue.screenshot({ path: join(root, 'queued-messages.png') });
    await input.fill('Draft typed after queue submission');
  } finally {
    fixture.releaseQueueFirst();
  }
  for (const answer of queueAnswers)
    await page.getByText(answer, { exact: true }).waitFor({ state: 'visible', timeout: 15000 });
  await queue.waitFor({ state: 'hidden' });
  const completed = await until(
    async () => {
      const state = await api(page, `/api/sessions/${sessionId}`);
      const runs = array(state.runs)
        .map((item) => record(item))
        .filter((run) => queuePrompts.some((text) => text === run.prompt));
      const draft = record(record(state.session).draft).text;
      if (
        runs.length === 3 &&
        runs.every((run) => run.status === 'completed') &&
        draft === 'Draft typed after queue submission'
      )
        return runs;
    },
    5000,
    'Queued runs and the newer draft persisted',
  );
  assert.deepEqual(fixture.evidence.queueRequests, [...queuePrompts]);
  assert.equal((await input.innerText()).trim(), 'Draft typed after queue submission');
  await input.fill('');
  ctx.evidence.checks.sessionMessageQueue = {
    realSdk: true,
    enterWhileActive: true,
    fifo: true,
    completedRuns: completed.length,
    withdrawalPreventedDispatch: true,
    priorAnswerInContext: true,
    newerDraftPreserved: true,
    paidModelCalls: 0,
  };
  await ctx.save();
}

export async function attachmentLiveSdk(
  run: Launch,
  fixture: Fixtures,
  sessionId: string,
  ctx: DriverContext,
) {
  ctx.evidence.phase = 'live-insert-sdk';
  await ctx.save();
  const { page } = run;
  const route = `/api/sessions/${sessionId}`;
  const input = page.getByRole('textbox', { name: '继续对话', exact: true });
  await input.fill(liveInitial);
  await input.press('Enter');
  await until(async () => fixture.evidence.liveRequests[0], 10_000, 'SDK starts the held reply');
  await input.fill(liveInserted);
  await input.press('Enter');
  const queue = page.getByRole('region', { name: '待处理消息', exact: true });
  await queue.getByRole('button', { name: '立即插入消息 1', exact: true }).click();
  await page.getByText(liveAnswer, { exact: true }).waitFor({ state: 'visible', timeout: 18_000 });
  const insertedRun = await until(
    async () => {
      const snapshot = await api(page, route);
      const live = array(snapshot.runs)
        .map((item) => record(item))
        .find((item) => item.prompt === liveInitial);
      return live?.status === 'completed' && array(record(snapshot.messageQueue).items).length === 0
        ? snapshot
        : undefined;
    },
    6000,
    'Live input is acknowledged and completes on the current run',
  );
  const messages = array(insertedRun.messages).map((item) => record(item));
  assert.equal(
    messages.find((row) => row.text === liveInserted)?.runId,
    messages.find((row) => row.text === liveInitial)?.runId,
  );
  assert.deepEqual(fixture.evidence.liveRequests, [liveInitial, liveInserted]);
  ctx.evidence.checks.liveInput = {
    sameRun: true,
    interruptedHeldReply: true,
    acknowledged: true,
    realSdk: true,
  };

  ctx.evidence.phase = 'large-document-attachment';
  await ctx.save();
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet(
      Array.from({ length: 700 }, (_, index) => [String(index), 'x'.repeat(32000)]),
    ),
    'Large',
  );
  const target = XLSX.utils.aoa_to_sheet([['role', 'code']]);
  target.A245 = { t: 's', v: 'last-hiring-record' };
  target['!ref'] = 'A1:B245';
  XLSX.utils.book_append_sheet(book, target, 'Target');
  const bytes: Buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: false });
  assert.ok(bytes.length > 20 * 1024 * 1024);
  const name = '岗位资料.xlsx';
  // The composer keeps its file input hidden, which Playwright's setInputFiles
  // actionability check rejects; set the file through CDP directly instead.
  const attachmentPath = join(root, name);
  await writeFile(attachmentPath, bytes);
  const cdp = await page.context().newCDPSession(page);
  try {
    const documentNode = (await cdp.send('DOM.getDocument')) as { root: { nodeId: number } };
    const inputNode = (await cdp.send('DOM.querySelector', {
      nodeId: documentNode.root.nodeId,
      selector: 'form[aria-label="撰写任务"] input[type=file]',
    })) as { nodeId: number };
    assert.ok(inputNode.nodeId > 0, 'Composer file input must exist');
    await cdp.send('DOM.setFileInputFiles', { files: [attachmentPath], nodeId: inputNode.nodeId });
  } finally {
    await cdp.detach();
  }
  const preview = page.getByRole('button', { name: `预览附件 ${name}`, exact: true });
  await preview.waitFor({ state: 'visible', timeout: 12000 });
  await preview.click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  const link = dialog.getByRole('link', { name: '下载原件', exact: true });
  await link.waitFor({ state: 'visible' });
  const href = await link.getAttribute('href');
  assert.ok(href && href.endsWith('/download'));
  const downloaded = await page.evaluate(async (path) => {
    const response = await fetch(path);
    const file = await response.arrayBuffer();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', file)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
    return { bytes: file.byteLength, hash, status: response.status };
  }, href);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.bytes, bytes.length);
  assert.equal(downloaded.hash, createHash('sha256').update(bytes).digest('hex'));
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await input.fill(documentPrompt);
  await input.press('Enter');
  await page
    .getByText(documentAnswer, { exact: true })
    .waitFor({ state: 'visible', timeout: 25000 });
  await until(
    async () => {
      const snapshot = await api(page, route);
      return (
        array(snapshot.runs)
          .map((item) => record(item))
          .some((item) => item.prompt === documentPrompt && item.status === 'completed') ||
        undefined
      );
    },
    6000,
    'Document Read completed',
  );
  assert.equal(fixture.evidence.documentRequests, 2);
  ctx.evidence.checks.largeDocumentAttachment = {
    bytes: bytes.length,
    directDownload: true,
    originalBytesMatch: true,
    nativeSdkRead: true,
    row245: true,
    realSdk: true,
  };
  await ctx.save();
}
