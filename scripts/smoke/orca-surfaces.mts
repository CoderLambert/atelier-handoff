/**
 * @file 验证 Orca 项目白板、脚本和 Git 面板的试用流程。
 * @implementation 鼠标操作与实际存储、脚本进程及仓库变化相互核对，所有查询限定当前隔离项目。
 * @updated 2027-01-01T02:29:00+08:00
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { FrameLocator, Page } from 'playwright-core';
import { z } from 'zod';

const drawingResponse = z.object({ item: z.object({ value: z.string() }).nullable() });
const drawing = z.object({
  elements: z.array(
    z.object({ id: z.string(), type: z.string(), isDeleted: z.boolean().optional() }),
  ),
});

export async function exerciseDrawing(ui: Page, view: FrameLocator) {
  await ui.getByRole('button', { name: '最大化视图' }).click();
  const canvas = view.locator('canvas.interactive');
  await canvas.waitFor();
  const staticCanvas = view.locator('canvas.static').first();
  async function inkPixels() {
    return staticCanvas.evaluate((element) => {
      if (!(element instanceof HTMLCanvasElement)) throw new Error('Expected drawing canvas');
      const context = element.getContext('2d');
      if (!context) throw new Error('No drawing context');
      const { data } = context.getImageData(0, 0, element.width, element.height);
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i + 3] ?? 0) > 80 && (data[i] ?? 255) < 128) ink++;
      }
      return ink;
    });
  }
  const empty = await inkPixels();
  const bootstrap: unknown = await ui.evaluate(async () => (await fetch('/api/bootstrap')).json());
  const {
    projects: [{ id: scope }],
  } = z.object({ projects: z.tuple([z.object({ id: z.uuid() })]) }).parse(bootstrap);
  async function rectangleId() {
    const raw: unknown = await ui.evaluate(async (scope) => {
      const response = await fetch(
        '/api/plugins/orca.excalidraw/storage?' +
          new URLSearchParams({ scope: 'project:' + scope, key: 'drawing' }),
      );
      if (!response.ok) throw new Error('Drawing read failed: ' + response.status);
      return response.json();
    }, scope);
    const item = drawingResponse.parse(raw).item;
    return item
      ? drawing
          .parse(JSON.parse(item.value))
          .elements.find((e) => !e.isDeleted && e.type === 'rectangle')?.id
      : undefined;
  }
  await view.locator('label:has([data-testid="toolbar-rectangle"])').click();
  const box = await canvas.boundingBox();
  assert.ok(box && box.height > 200 && box.width > 400);
  await ui.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.38);
  await ui.mouse.down();
  await ui.mouse.move(box.x + box.width * 0.63, box.y + box.height * 0.62, { steps: 12 });
  await ui.mouse.up();
  await expect.poll(rectangleId, { timeout: 12000 }).toBeTruthy();
  const persisted = await rectangleId();
  await ui.getByRole('button', { name: '关闭标签页 Excalidraw', exact: true }).click();
  await canvas.waitFor({ state: 'detached' });
  await ui.locator('button[data-plugin-id="orca.excalidraw"]').click();
  await canvas.waitFor();
  assert.equal(await rectangleId(), persisted);
  await expect.poll(inkPixels, { timeout: 12000 }).toBeGreaterThan(empty + 100);
  console.log('Drawing restored its saved rectangle ' + persisted + ' onto the reopened canvas.');
}

export async function exerciseScripts(ui: Page, view: FrameLocator, project: string) {
  const row = (script: string) =>
    view.locator(`[data-action=activate][data-script="${script}"]`).first();
  const dialog = ui.getByRole('dialog', { name: '运行项目脚本？' });
  const output = view.locator('details pre');
  async function review(script: string) {
    const target = row(script);
    await target.hover();
    await target.locator('[data-action=run]').click();
    await dialog.getByText(script, { exact: true }).waitFor();
  }
  const evidence = join(project, 'verify-runs.txt');
  await review('verify');
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await assert.rejects(readFile(evidence), { code: 'ENOENT' });
  await review('verify');
  await dialog.getByRole('button', { name: '运行', exact: true }).click();
  await expect(output).toContainText(/(?:^|\n)32639(?:\r*\n|$)/);
  await expect(view.locator('details summary')).toContainText(/已退出|Exited/);
  assert.equal(await readFile(evidence, 'utf8'), 'one\n');
  await review('watch');
  await dialog.getByRole('button', { name: '运行', exact: true }).click();
  await expect(output).toContainText(/(?:^|\n)WATCH_READY(?:\r*\n|$)/);
  const pid = Number(await readFile(join(project, 'watch.pid'), 'utf8'));
  assert.ok(Number.isSafeInteger(pid) && pid > 1);
  process.kill(pid, 0);
  await row('watch').hover();
  await row('watch').locator('[data-action=stop]').click();
  await expect(view.locator('details summary')).toContainText(/已停止|Stopped/);
  await expect
    .poll(
      () => {
        try {
          process.kill(pid, 0);
          return false;
        } catch (err) {
          if (err instanceof Error && 'code' in err && err.code === 'ESRCH') return true;
          throw err;
        }
      },
      { timeout: 8000 },
    )
    .toBe(true);
  console.log(
    'Cancelled script did not run, approved arithmetic returned 32639, and stopped watch PID exited.',
  );
}

export async function exerciseGit(view: FrameLocator) {
  await view.getByText('orca-note.txt', { exact: true }).first().click();
  await view.getByText('orca changed line', { exact: true }).first().waitFor();
  assert.equal(await view.locator('.sheet-head .icon-btn:not(.sheet-close):visible').count(), 0);
  await view.locator('.sheet-close:visible').click();
  await view
    .locator('#tabs')
    .getByText(/^(History|历史记录|历史)$/u)
    .click();
  await view.getByText('Orca fixture initial commit', { exact: true }).first().click();
  await view.locator('.commit-detail').waitFor();
  await view
    .locator('.inline-files, .sheet-body')
    .filter({ hasText: 'orca-note.txt' })
    .first()
    .waitFor();
  assert.equal(await view.locator('.commit-detail .actions-wrap button:visible').count(), 0);
  console.log('Git working-tree diff and commit file details visible with read-only controls.');
}
