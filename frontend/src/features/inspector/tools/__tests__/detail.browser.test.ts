/**
 * @file 验证共享工具详情的命令、回执、原始文本回退及可访问交互的浏览器行为。
 * @implementation 通过浏览器验证初始折叠不挂载正文、键盘展开、实时回执、安全文本与不同容器宽度。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import type { ToolCall } from '@shared/types';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, mountComponentBundle } from '#e2e/drivers/component-bundle.js';

function tool(patch: Partial<ToolCall> & { command?: string } = {}): ToolCall {
  return {
    id: 'tool-fixture',
    runId: 'run-fixture',
    sessionId: 'session-fixture',
    name: 'Bash',
    inputSummary: JSON.stringify({ command: 'printf fixture', description: '打印测试内容' }),
    status: 'succeeded',
    output: JSON.stringify({ stdout: 'fixture\n', stderr: '', interrupted: false }),
    startedAt: '2026-11-22T10:00:00.000Z',
    endedAt: '2026-11-22T10:00:01.000Z',
    ...patch,
  };
}

const semicolonCommand = String.raw`printf 'first;\n'; export SAMPLE=$(printf x; printf y); printf '%s\n' "$SAMPLE"`;

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { bindTranscriptTool } from '@/use-query/sessions/transcript-receipt';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { ToolDetail, ToolDetailBody, toolCallSummary } from '@features/inspector/tools/detail';
  import { uiI18n } from '@/i18n';
  const root = createRoot(document.getElementById('app'));
  const queryClient = new QueryClient();
  window.renderScopedFixture = (tool, scope) => {
    bindTranscriptTool(tool, scope, {
      id: 'entry', position: 1, revision: 2, kind: 'tool', runId: tool.runId,
      toolCallId: tool.id, name: tool.name, status: tool.status,
      startedAt: tool.startedAt, endedAt: tool.endedAt, hasDetails: true,
    });
    root.render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider><ToolDetail tool={tool} automaticallyApproved={false} /></TooltipProvider>
      </QueryClientProvider>,
    );
  };
  window.changeFixtureLanguage = (locale) => uiI18n.changeLanguage(locale);
  window.outputClicks = 0;
  window.renderFixture = (toolValue, variant = 'default', body = false, outputAction = true) => {
    const Component = body ? ToolDetailBody : ToolDetail;
    root.render(
      <TooltipProvider>
        <Component
          key={toolValue.id}
          tool={toolValue}
          variant={variant}
          automaticallyApproved
          onOutput={outputAction ? () => { window.outputClicks++; } : undefined}
        />
      </TooltipProvider>,
    );
  };
  window.summaryFixture = toolCallSummary;
`;

test('tool renderer keeps command and status discoverable, supports keyboard disclosure, live receipts, safe text and full-output actions in local fixtures', async ({
  page,
}) => {
  const utilities = await compile(
    readFileSync(path.join(FRONTEND_ROOT, 'src/styles.css'), 'utf8'),
    {
      base: path.join(FRONTEND_ROOT, 'src'),
      onDependency() {},
    },
  );
  const candidates = [
    'features/inspector/shared.tsx',
    'components/ui/badge.tsx',
    'components/ui/button.tsx',
  ].flatMap((rel) =>
    readFileSync(path.join(FRONTEND_ROOT, 'src', rel), 'utf8').split(/[\s"'`{}<>]/u),
  );
  const styles = utilities.build(candidates);

  const external: string[] = [];
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('**/*', async (route) => {
    if (new URL(route.request().url()).hostname !== '127.0.0.1') {
      external.push(route.request().url());
      await route.abort();
    } else {
      await route.continue();
    }
  });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'zh',
    headHtml: `<style>${styles}</style>`,
    bodyHtml: '<main id="app" style="padding:16px;max-width:860px"></main>',
    entryCode: ENTRY_CODE,
  });

  try {
    const render = async (
      value: ToolCall,
      variant = 'default',
      body = false,
      outputAction = true,
    ) => {
      await page.evaluate(
        ({ value: v, variant: vr, body: b, outputAction: oa }) =>
          Reflect.get(window, 'renderFixture')(v, vr, b, oa),
        { value, variant, body, outputAction },
      );
      await page.waitForFunction(
        (id) =>
          document.querySelector('[data-tool-id]')?.getAttribute('data-tool-id') === id ||
          (!document.querySelector('details') &&
            document.querySelector('.tool-detail__id')?.textContent === id),
        value.id,
      );
    };

    for (const status of [
      'running',
      'awaiting_permission',
      'succeeded',
      'failed',
      'denied',
      'canceled',
    ] as const) {
      await render(tool({ id: `contrast-${status}`, status }));
      const contrast = await page
        .locator('.tool-detail__status [data-slot="badge"]')
        .evaluate((element) => {
          const style = getComputedStyle(element);
          const [foreground = 0, background = 0] = [style.color, style.backgroundColor].map(
            (color) =>
              (color.match(/[\d.]+/gu) ?? []).slice(0, 3).reduce((sum, channel, index) => {
                const value = Number(channel) / 255;
                const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
                return sum + linear * ([0.2126, 0.7152, 0.0722][index] ?? 0);
              }, 0),
          );
          return {
            ratio:
              (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
            foreground: style.color,
            background: style.backgroundColor,
          };
        });
      expect(contrast.ratio).toBeGreaterThanOrEqual(4.5);
    }

    await render(tool());
    const summary = page.locator('.tool-detail__summary');
    expect(await summary.innerText()).toMatch(
      /Bash[\s\S]*printf fixture[\s\S]*自动批准[\s\S]*成功/u,
    );
    expect(await page.locator('details').getAttribute('open')).toBeNull();
    await expect(page.locator('.tool-detail__body')).toHaveCount(0);
    expect(await page.getByLabel('命令', { exact: true }).isVisible()).toBe(false);
    await summary.focus();
    await page.keyboard.press('Enter');
    expect(await page.getByLabel('命令', { exact: true }).innerText()).toBe('printf fixture');
    expect(await page.getByLabel('stdout', { exact: true }).innerText()).toBe('fixture\n');
    expect(await page.getByLabel('执行结果').innerText()).toMatch(/退出码[\s\S]*未提供/u);
    await page.keyboard.press('Enter');
    expect(await page.getByLabel('命令', { exact: true }).isVisible()).toBe(false);

    await render(
      tool({
        id: 'compact-receipt',
        output: JSON.stringify({
          stdout: 'result',
          stderr: '',
          interrupted: false,
          isImage: false,
          noOutputExpected: false,
        }),
      }),
    );
    await page.locator('.tool-detail__summary').click();
    expect(await page.getByLabel('stderr', { exact: true }).count()).toBe(0);
    expect(await page.getByLabel('原始回执', { exact: true }).isVisible()).toBe(false);
    expect(
      (await page.getByLabel('输出', { exact: true }).innerText()).includes('noOutputExpected'),
    ).toBe(false);
    await page.locator('.tool-detail__raw > summary').click();
    expect(await page.getByLabel('原始回执', { exact: true }).innerText()).toMatch(
      /noOutputExpected/u,
    );

    await render(
      tool({
        id: 'empty-receipt',
        output: JSON.stringify({
          stdout: '',
          stderr: '',
          interrupted: false,
          isImage: false,
          noOutputExpected: true,
        }),
      }),
    );
    await page.locator('.tool-detail__summary').click();
    expect(await page.getByLabel('输出', { exact: true }).innerText()).toMatch(/（无输出）/u);
    expect(await page.getByLabel('stdout', { exact: true }).count()).toBe(0);
    expect(await page.getByLabel('stderr', { exact: true }).count()).toBe(0);

    await render(tool({ id: 'semicolon-command', command: semicolonCommand }), 'compact');
    await page.locator('.tool-detail__summary').click();
    const multiline = await page.getByLabel('命令', { exact: true }).evaluate((element) => {
      const range = document.createRange();
      const lineTops = [...element.querySelectorAll('.tool-detail__command-line')].map((line) => {
        range.selectNodeContents(line);
        return range.getClientRects()[0]?.top;
      });
      range.selectNodeContents(element);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      const selected = selection?.toString();
      selection?.removeAllRanges();
      return { lineTops, selected, source: element.textContent };
    });
    expect(multiline.lineTops.length).toBe(3);
    expect(new Set(multiline.lineTops).size).toBe(3);
    expect(multiline.source).toBe(semicolonCommand);
    expect(multiline.selected).toBe(semicolonCommand);

    const unsafe =
      '<img src="https://outside.invalid/track" onerror="window.pwned=true"><script>window.pwned=true</script>';
    const fullCommand = `printf '${unsafe}'\n${'x'.repeat(5000)}\ncommand-tail`;
    await render(
      tool({
        id: 'preserved',
        command: fullCommand,
        inputSummary: '{"command":"truncated',
        output: unsafe,
      }),
      'compact',
    );
    await page.locator('.tool-detail__summary').click();
    expect(await page.getByLabel('命令', { exact: true }).textContent()).toBe(fullCommand);
    expect(await page.getByLabel('原始回执', { exact: true }).textContent()).toBe(unsafe);
    expect(await page.locator('#app img, #app script, #app iframe').count()).toBe(0);
    expect(await page.evaluate(() => Reflect.get(window, 'pwned'))).toBeUndefined();
    expect(await page.locator('pre[aria-label="参数"]').isVisible()).toBe(false);
    await page.getByText('原始参数', { exact: true }).click();
    expect(await page.getByLabel('参数', { exact: true }).first().innerText()).toMatch(/历史截断/u);
    expect(await page.locator('pre[aria-label="参数"]').textContent()).toBe(
      '{"command":"truncated',
    );

    await render(tool({ id: 'waiting', status: 'running', output: '', endedAt: null }));
    await page.locator('.tool-detail__summary').click();
    expect(await page.getByRole('status').innerText()).toMatch(/等待工具返回真实回执/u);
    expect(await page.getByLabel('stdout', { exact: true }).count()).toBe(0);
    await render(
      tool({
        id: 'waiting',
        output: '{"stdout":"late reply","stderr":"warning","interrupted":true}',
      }),
    );
    await page.getByLabel('stdout', { exact: true }).waitFor();
    expect(await page.getByLabel('stdout', { exact: true }).textContent()).toBe('late reply');
    expect(await page.getByLabel('stderr', { exact: true }).textContent()).toBe('warning');
    expect(await page.locator('.tool-detail__summary').innerText()).toMatch(/已中断/u);
    expect(await page.getByRole('status').count()).toBe(0);

    const longText = 'recorded line\n'.repeat(150) + 'recorded-tail';
    await render(
      tool({
        id: 'long',
        name: 'mcp__atelier__run_command',
        output: JSON.stringify({ output: longText, code: 0, truncated: false }),
        outputTruncated: true,
        outputLength: 90000,
      }),
      'compact',
    );
    await page.locator('.tool-detail__summary').click();
    expect(
      (await page.getByLabel('stdout / stderr（合并）', { exact: true }).textContent())?.includes(
        'recorded-tail',
      ),
    ).toBe(false);
    await page.getByRole('button', { name: /展开已记录输出/u }).click();
    expect(await page.getByLabel('stdout / stderr（合并）', { exact: true }).textContent()).toBe(
      longText,
    );
    expect(
      await page
        .getByLabel('stdout / stderr（合并）', { exact: true })
        .evaluate((element) => getComputedStyle(element).maxHeight),
    ).toBe('180px');
    await page.getByRole('button', { name: /查看完整输出/u }).click();
    expect(await page.evaluate(() => Reflect.get(window, 'outputClicks'))).toBe(1);
    expect(await page.getByLabel('执行结果').innerText()).toMatch(/退出码[\s\S]*0/u);

    await render(
      tool({ id: 'no-action', output: '{"stdout":"cut', outputTruncated: true }),
      'default',
      false,
      false,
    );
    await page.locator('.tool-detail__summary').click();
    expect(await page.getByRole('button', { name: /查看完整输出/u }).count()).toBe(0);
    expect(await page.getByLabel('输出', { exact: true }).innerText()).toMatch(
      /当前未提供完整输出入口/u,
    );

    for (const variant of ['default', 'compact']) {
      await render(
        tool({
          id: `scroll-limits-${variant}`,
          command: 'printf line\n'.repeat(100),
          inputSummary: JSON.stringify({
            options: Array.from({ length: 100 }, (_, index) => index),
          }),
          output: JSON.stringify({ stdout: longText, stderr: longText, interrupted: false }),
        }),
        variant,
        true,
      );
      const inputLimit = variant === 'compact' ? 120 : 176;
      const outputLimit = variant === 'compact' ? 180 : 288;
      const sizes = await page.locator('.tool-detail__pre').evaluateAll((elements) =>
        elements.map((element) => ({
          input: element.closest('.tool-detail__section--input') !== null,
          maxHeight: getComputedStyle(element).maxHeight,
          height: element.clientHeight,
          scrollHeight: element.scrollHeight,
        })),
      );
      expect(sizes.length).toBe(4);
      for (const size of sizes) {
        const limit = size.input ? inputLimit : outputLimit;
        expect(size.maxHeight).toBe(`${String(limit)}px`);
        expect(size.height).toBe(limit);
        expect(size.scrollHeight).toBeGreaterThan(size.height);
      }
    }

    await page.evaluate((text) => {
      const reader = document.createElement('div');
      reader.className = 'tool-output-dialog__reader';
      const pre = document.createElement('pre');
      pre.textContent = text;
      reader.append(pre);
      document.body.append(reader);
    }, longText);
    const fullOutput = page.locator('.tool-output-dialog__reader pre');
    expect(await fullOutput.textContent()).toBe(longText);
    expect(await fullOutput.evaluate((element) => getComputedStyle(element).maxHeight)).toBe(
      'none',
    );
    await page.locator('.tool-output-dialog__reader').evaluate((element) => element.remove());

    await render(
      tool({
        id: 'body-only',
        name: 'Read',
        inputSummary: '{"file_path":"/fixture/source.ts"}',
        output: 'plain result',
      }),
      'default',
      true,
    );
    await page.getByLabel('返回结果', { exact: true }).waitFor();
    expect(await page.locator('details, summary').count()).toBe(0);
    expect(await page.getByText('自动批准', { exact: true }).count()).toBe(1);
    expect(await page.getByLabel('返回结果', { exact: true }).textContent()).toBe('plain result');

    for (const width of [1280, 1440, 1920]) {
      await page.setViewportSize({
        width,
        height: width === 1280 ? 800 : width === 1440 ? 900 : 1080,
      });
      for (const containerWidth of [320, 860]) {
        await page.locator('#app').evaluate((element, size) => {
          element.style.width = `${String(size)}px`;
        }, containerWidth);
        const description = 'Inspect the workspace for matching files';
        const value = tool({
          id: `layout-${String(width)}-${String(containerWidth)}`,
          command: 'node ' + 'long-command-'.repeat(300),
          inputSummary: JSON.stringify({ description }),
          output: longText,
        });
        await render(value, 'compact');
        const compactSummary = page.locator('.tool-detail__summary');
        expect(await compactSummary.getByText(description, { exact: true }).isVisible()).toBe(true);
        await compactSummary.click();
        const commandPreview = await page
          .getByLabel('命令', { exact: true })
          .evaluate((element) => ({
            height: element.clientHeight,
            scrollHeight: element.scrollHeight,
          }));
        expect(commandPreview.height).toBeLessThanOrEqual(120);
        expect(commandPreview.height).toBeLessThan(commandPreview.scrollHeight);
        const layout = await page.locator('details').evaluate((element) => ({
          width: element.clientWidth,
          scrollWidth: element.scrollWidth,
        }));
        expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width + 1);
        expect(
          (await page.locator('.tool-detail__summary').boundingBox())?.height ?? 100,
        ).toBeLessThan(60);
      }
    }

    await page.evaluate(() => Reflect.get(window, 'changeFixtureLanguage')('en'));
    await page.getByText('Succeeded', { exact: true }).waitFor();
    expect(await page.getByLabel('Command', { exact: true }).isVisible()).toBe(true);
    expect(await page.getByRole('region', { name: 'Output', exact: true }).isVisible()).toBe(true);
    expect(mounted.pageErrors).toEqual([]);
    expect(external).toEqual([]);
  } finally {
    await mounted.close();
  }
});

test('scoped tool details load on disclosure, retry a temporary error and page the full receipt', async ({
  page,
}) => {
  const scope = {
    sessionId: 'session-fixture',
    projectId: 'project-fixture',
    instanceId: 'instance',
    generation: 'generation',
  };
  const scopedTool = tool({ inputSummary: '', output: '' });
  let details = 0;
  const offsets: number[] = [];
  await page.route('**/api/sessions/session-fixture/transcript/**', async (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('projectId')).toBe(scope.projectId);
    if (url.pathname.endsWith('/tool-calls/tool-fixture')) {
      details++;
      if (details === 1) {
        await route.fulfill({
          status: 503,
          json: { error: { code: 'SESSION_TRANSCRIPT_NOT_READY' } },
        });
      } else {
        await route.fulfill({
          json: {
            version: 1,
            scope,
            toolCallId: scopedTool.id,
            revision: 2,
            sections: [
              {
                kind: 'output',
                content: {
                  format: 'reference',
                  contentId: 'receipt',
                  revision: 2,
                  preview: 'preview',
                  utf16Length: 8,
                },
              },
            ],
          },
        });
      }
      return;
    }
    const offset = Number(url.searchParams.get('offset'));
    offsets.push(offset);
    await route.fulfill({
      json: {
        version: 1,
        scope,
        contentId: 'receipt',
        revision: 2,
        utf16Length: 8,
        offset,
        text: offset === 0 ? 'abcd' : 'efgh',
        nextOffset: offset === 0 ? 4 : null,
      },
    });
  });

  const mounted = await mountComponentBundle(page, {
    htmlLang: 'en',
    bodyHtml: '<main id="app"></main>',
    entryCode: ENTRY_CODE,
  });
  try {
    await page.evaluate(
      async ({ tool, scope }) => {
        if (
          !('changeFixtureLanguage' in window) ||
          typeof window.changeFixtureLanguage !== 'function' ||
          !('renderScopedFixture' in window) ||
          typeof window.renderScopedFixture !== 'function'
        )
          throw new Error('The scoped fixture did not initialize');
        await window.changeFixtureLanguage('en');
        window.renderScopedFixture(tool, scope);
      },
      { tool: scopedTool, scope },
    );
    const disclosure = page.locator('summary');
    await expect(disclosure).toBeVisible();
    expect(details).toBe(0);
    await disclosure.click();
    await expect(page.getByRole('alert')).toContainText('Session content is still preparing');
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText('preview', { exact: true })).toBeVisible();
    expect(details).toBe(2);
    expect(offsets).toEqual([]);
    await page.getByRole('button', { name: 'Read full content' }).click();
    await expect(page.getByText('abcd', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('efgh', { exact: true })).toBeVisible();
    expect(offsets).toEqual([0, 4]);
    await disclosure.click();
    await expect(page.getByText('efgh', { exact: true })).toHaveCount(0);
  } finally {
    await mounted.close();
  }
});
