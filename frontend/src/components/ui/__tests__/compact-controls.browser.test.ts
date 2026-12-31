/**
 * @file 在 Chromium 中验证会话页紧凑控件的共享组合。
 * @implementation 加载宿主主题和工具类，在三档容器宽度验证溢出、完整标签、菜单键盘交互与默认尺寸。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';
import { readResolvedCss } from '@/test-utils/read-resolved-css';

const ENTRY_CODE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Ellipsis } from 'lucide-react';
  import { Button } from '@components/ui/button';
  import { Badge } from '@components/ui/badge';
  import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  } from '@components/ui/dropdown-menu';
  import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
  import { AppTooltip, TooltipProvider } from '@components/ui/tooltip';

  const english = document.documentElement.lang === 'en';
  const label = english ? {
    session: 'Reviewing the shared workbench controls in the narrow conversation layout',
    usage: 'Context usage', more: 'More actions', send: 'Send',
    search: 'Search session', branch: 'Select branch', status: 'Running', detail: 'Usage details',
  } : {
    session: '调整工作台分栏以后再次确认会话视图里的所有共享操作都能正常使用',
    usage: '上下文用量', more: '更多操作', send: '发送',
    search: '搜索会话', branch: '选择分支', status: '运行中', detail: '用量详情',
  };

  createRoot(document.getElementById('app')).render(
    <TooltipProvider>
      <div data-testid="panel">
        <div className="flex min-w-0 items-center gap-2 bg-background p-2 text-foreground" data-testid="row">
          <AppTooltip content={label.session}>
            <Button size="xs" variant="ghost" className="flex-1 justify-start">
              <span data-testid="session-label" className="truncate">{label.session}</span>
            </Button>
          </AppTooltip>
          <Badge variant="success" data-testid="status">{label.status}</Badge>
          <Popover>
            <PopoverTrigger asChild>
              <AppTooltip content={label.usage}>
                <Button size="xs" variant="ghost" className="shrink-0" aria-label={label.usage}>33%</Button>
              </AppTooltip>
            </PopoverTrigger>
            <PopoverContent aria-label={label.detail} side="bottom">{label.detail}</PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <AppTooltip content={label.more}>
                <Button size="icon-xs" variant="ghost" aria-label={label.more}><Ellipsis aria-hidden="true" /></Button>
              </AppTooltip>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>{label.search}</DropdownMenuItem>
              <DropdownMenuItem>{label.branch}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="xs" className="shrink-0" data-testid="send">{label.send}</Button>
        </div>
      </div>
      <Button data-testid="default-button">{label.send}</Button>
    </TooltipProvider>,
  );
`;

test('compact controls keep actions available at 320, 460 and 720px in both themes', async ({
  page,
  mountBundle,
}, testInfo) => {
  const source = path.join(FRONTEND_ROOT, 'src');
  const utilities = await compile(readResolvedCss(path.join(source, 'styles.css')), {
    base: source,
    onDependency() {},
  });
  const files = ['button', 'badge', 'dropdown-menu', 'popover', 'tooltip'].map((component) =>
    readFileSync(path.join(source, 'components', 'ui', `${component}.tsx`), 'utf8'),
  );
  const candidates = [ENTRY_CODE, ...files].flatMap((text) =>
    Array.from(text.matchAll(/['"]([^'"\n]+)['"]/g), (match) => match[1] ?? '').flatMap((value) =>
      value.split(/\s+/),
    ),
  );
  const styles = utilities.build(candidates);

  for (const [language, theme] of [
    ['en', 'classic'],
    ['zh-CN', 'midnight'],
  ] as const) {
    await mountBundle({
      entryCode: ENTRY_CODE,
      htmlLang: language,
      headHtml: `<style>${styles}</style><script>document.documentElement.dataset.theme = '${theme}'</script>`,
    });
    const panel = page.getByTestId('panel');
    const row = page.getByTestId('row');
    const title = page.getByTestId('session-label');
    const titleButton = row
      .getByRole('button', { name: (await title.textContent()) ?? '' })
      .first();
    const usage = row.getByRole('button', { name: /Context usage|上下文用量/ });
    const more = row.getByRole('button', { name: /More actions|更多操作/ });
    const send = page.getByTestId('send');
    await expect(titleButton).toBeVisible();
    await expect(page.getByTestId('status')).toHaveText(/Running|运行中/);
    await expect(send).toHaveCSS('height', '28px');
    await expect(page.getByTestId('default-button')).toHaveCSS('height', '36px');

    for (const width of [320, 460, 720]) {
      await panel.evaluate((element, value) => (element.style.width = `${value}px`), width);
      await expect(row).toHaveCSS('width', `${width}px`);
      expect(await row.evaluate((element) => element.scrollWidth)).toBe(width);
      const initialHeight = await row.evaluate((element) => element.getBoundingClientRect().height);
      await page.screenshot({
        path: testInfo.outputPath(`${theme}-${width}.png`),
        clip: { x: 0, y: 0, width, height: initialHeight },
      });

      await titleButton.focus();
      await expect(page.getByRole('tooltip')).toHaveCount(1);
      await expect(page.getByRole('tooltip')).toHaveText((await title.textContent()) ?? '');
      if (width < 720) {
        expect(await title.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
          true,
        );
      }
      await page.keyboard.press('Escape');
      await page.keyboard.press('Tab');
      await expect(usage).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(usage).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(more).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menu')).toBeVisible();
      await expect(page.getByRole('menuitem').first()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('menuitem').last()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(more).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(send).toBeFocused();
      expect(await row.evaluate((element) => element.getBoundingClientRect().height)).toBe(
        initialHeight,
      );
    }
  }
});
