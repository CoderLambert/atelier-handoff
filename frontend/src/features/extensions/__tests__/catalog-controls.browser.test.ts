/**
 * @file 验证共享目录控件与受控开关的交互契约（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture 核对受控开关、目录选择与筛选回调，以及下拉键盘操作、禁用选项和必填校验。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from '@tailwindcss/node';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';
import { readResolvedCss } from '@/test-utils/read-resolved-css';

const ENTRY_CODE = `
  import React, { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { CatalogProjectSelect, CatalogToolbar } from '@components/catalog-toolbar';
  import { Switch } from '@components/ui/switch';
  import { OptionsSelect } from '@components/options-select';
  function App() {
    const [checked, setChecked] = useState(false);
    const [locked, setLocked] = useState(false);
    const [accept, setAccept] = useState(false);
    const [calls, setCalls] = useState(0);
    const [project, setProject] = useState('a');
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState('');
    const [target, setTarget] = useState('');
    return <>
      <form className="ext-dialog" onSubmit={(event) => event.preventDefault()}>
        <fieldset disabled={locked}>
          <label htmlFor="feature">Enable feature</label>
          <p id="feature-help">Changes stay controlled by the parent.</p>
          <Switch id="feature" checked={checked} aria-describedby="feature-help"
            onCheckedChange={(value) => { setCalls((old) => old + 1); if (accept) setChecked(value); }} />
        </fieldset>
        <output aria-label="Change calls">{calls}</output>
        <button type="button" onClick={() => setAccept(true)}>Accept changes</button>
        <button type="button" onClick={() => setLocked(!locked)}>Toggle lock</button>
      </form>
      <CatalogProjectSelect label="Current project" selectLabel="Choose project"
        value={project} options={[{value:'a',label:'Alpha'},{value:'b',label:'Beta'}]}
        emptyLabel="No projects" onValueChange={setProject} />
      <CatalogToolbar search={{ label:'Search catalog', placeholder:'Find entries', value:search, onChange:setSearch }}
        filter={{ label:'Status', value:filter, options:[{value:'',label:'All'},{value:'enabled',label:'Enabled'}], onChange:setFilter }}>
        <button type="button" onClick={() => { setSearch(''); setFilter(''); }}>Reset filters</button>
      </CatalogToolbar>
      <form id="required-select">
        <OptionsSelect aria-label="Select target service" required value={target} onValueChange={setTarget}
          options={[{value:'',label:'Choose service'},{value:'retired',label:'Unavailable service',disabled:true},{value:':ready',label:'Available service'}]}/>
      </form>
      <output aria-label="Catalog values">{JSON.stringify({project,search,filter})}</output>
    </>;
  }
  createRoot(document.getElementById('app')).render(<App />);
`;

test('catalog controls preserve controlled values, keyboard switching, labels and native form disabling', async ({
  page,
  mountBundle,
}) => {
  const srcRoot = path.join(FRONTEND_ROOT, 'src');
  const utilities = await compile(
    [
      readResolvedCss(path.join(srcRoot, 'styles.css')),
      readResolvedCss(path.join(srcRoot, 'features', 'extensions', 'extensions.css')),
    ].join('\n'),
    { base: srcRoot, onDependency() {} },
  );
  const candidates = [
    'components/catalog-toolbar.tsx',
    'components/options-select.tsx',
    'components/ui/select.tsx',
    'components/ui/switch.tsx',
  ].flatMap((relPath) =>
    Array.from(
      readFileSync(path.join(srcRoot, relPath), 'utf8').matchAll(/['"]([^'"\n]+)['"]/g),
      (match) => match[1] ?? '',
    ).flatMap((value) => value.split(/\s+/)),
  );
  const styles = utilities.build(candidates);

  const mounted = await mountBundle({
    entryCode: ENTRY_CODE,
    htmlLang: 'en',
    headHtml: `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${styles}</style>`,
  });

  const toggle = page.getByRole('switch', { name: 'Enable feature', exact: true });
  await expect(toggle).toBeVisible();
  expect(
    await toggle.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return { width: box.width, height: box.height };
    }),
  ).toEqual({ width: 40, height: 24 });
  await expect(toggle).toHaveAttribute('aria-describedby', 'feature-help');
  await toggle.press('Space');
  await expect(page.getByLabel('Change calls')).toHaveText('1');
  await expect(toggle).not.toBeChecked();
  await page.getByRole('button', { name: 'Accept changes' }).click();
  await page.getByText('Enable feature', { exact: true }).click();
  await expect(toggle).toBeChecked();
  await toggle.press('Space');
  await expect(toggle).not.toBeChecked();
  await toggle.click({ position: { x: 38, y: 12 } });
  await expect(toggle).toBeChecked();
  await page.getByRole('button', { name: 'Toggle lock' }).click();
  await expect(toggle).toBeDisabled();
  expect(
    await page
      .locator('[data-slot="switch-track"]')
      .evaluate((element) => getComputedStyle(element).opacity),
  ).toBe('0.5');
  await expect(page.getByLabel('Change calls')).toHaveText('4');
  await page.getByRole('button', { name: 'Toggle lock' }).click();
  await expect(toggle).toBeEnabled();

  const project = page.getByRole('combobox', { name: 'Choose project' });
  expect(await project.evaluate((element) => element.tagName)).toBe('BUTTON');
  await project.press('ArrowDown');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await project.evaluate((element) => document.activeElement === element)).toBe(true);
  await project.click();
  await page.getByRole('option', { name: 'Beta', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search catalog' }).fill('needle');
  const filter = page.getByRole('combobox', { name: 'Status' });
  await filter.click();
  await page.getByRole('option', { name: 'Enabled', exact: true }).click();
  expect(JSON.parse((await page.getByLabel('Catalog values').textContent()) ?? '{}')).toEqual({
    project: 'b',
    search: 'needle',
    filter: 'enabled',
  });
  await page.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search catalog' })).toHaveValue('');
  expect((await filter.textContent())?.trim()).toBe('All');
  expect((await project.textContent())?.trim()).toBe('Beta');

  const form = page.locator('#required-select');
  const target = page.getByRole('combobox', { name: 'Select target service' });
  const isValid = () =>
    form.evaluate((element) => element instanceof HTMLFormElement && element.checkValidity());
  expect(await isValid()).toBe(false);
  await target.click();
  await expect(
    page.getByRole('option', { name: 'Unavailable service', exact: true }),
  ).toBeDisabled();
  await page.getByRole('option', { name: 'Available service', exact: true }).click();
  expect(await isValid()).toBe(true);
  await target.click();
  await page.getByRole('option', { name: 'Choose service', exact: true }).click();
  expect(await isValid()).toBe(false);

  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
    [1920, 1080],
    [600, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await expect(page.getByRole('searchbox', { name: 'Search catalog' })).toBeVisible();
  }
  expect(mounted.pageErrors).toEqual([]);
});
