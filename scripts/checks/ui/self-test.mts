/**
 * @file 提供 UI 静态检查器的自测套件。
 * @implementation 断言 TSX 控件/颜色/字号/button type、CSS 焦点环/旧令牌/滚动条、隐藏 file 输入判定以及插件行数、硬编码颜色与原生控件（checkbox/textarea）双向棘轮规则。
 * @updated 2026-12-29T21:45:00-08:00
 */
import assert from 'node:assert/strict';
import { checkCss } from './css-checks.mjs';
import { checkPluginControls, checkTsx } from './tsx-checks.mjs';
import {
  checkPluginRatchet,
  checkTooltipRatchet,
  countHexColors,
  countLines,
  type PluginRatchetBudget,
  type TooltipRatchetBudget,
} from './types.mjs';

export function runUiSelfTest(): void {
  const sample = `import { Button as IconButton } from 'components/ui/button'; import { motion } from 'motion/react';
    const good = <IconButton size="icon" aria-label={t('close')} className="bg-primary" />;
    const bad = <IconButton size="icon" className={cn('btn text-amber-700', flag && 'bg-[#f22]')} />;`;
  assert.deepEqual(
    checkTsx(sample)
      .map(({ rule }) => rule)
      .sort(),
    ['color', 'color', 'icon-label', 'legacy-control', 'motion-import'],
  );
  assert.equal(
    checkCss(':root { --ui-card: #fff; } a { fill: url(#local); }', 'styles.css').length,
    0,
  );
  assert.equal(checkCss('.alert { background: rgb(12 20 30 / .4); }', 'feature.css').length, 1);
  assert.equal(
    checkCss('.item:focus-visible { outline: 2px solid var(--ui-ring); }', 'feature.css')[0]?.rule,
    'focus-outline',
  );
  // Raw controls in host: text, textarea, checkbox, radio, visible file are all direct hard errors
  const rawControlRes = checkTsx(
    `const a = <input type="text" />; const b = <textarea />; const c = <input type="checkbox" />;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    rawControlRes.map(({ rule, detail }) => [rule, detail]),
    [
      ['raw-control', '<input type="text">'],
      ['raw-control', '<textarea>'],
      ['raw-control', '<input type="checkbox">'],
    ],
  );
  assert.equal(checkTsx(`const a = <input />;`, 'components/ui/input.tsx').length, 0);
  assert.equal(checkCss('.meta { font-size: 11.5px; }', 'feature.css')[0]?.rule, 'raw-font-size');
  assert.equal(checkCss('.meta { color: var(--muted); }', 'feature.css')[0]?.rule, 'legacy-token');

  // Radio input banned
  const radioRes = checkTsx(`const r = <input type="radio" name="a" />;`, 'features/demo.tsx');
  assert.equal(radioRes[0]?.rule, 'raw-control');
  assert.equal(radioRes[0]?.detail, '<input type="radio">');

  // File input: visible banned, hidden / sr-only / *-sr-only / display:none allowed
  const visibleFileRes = checkTsx(`const f = <input type="file" />;`, 'features/demo.tsx');
  assert.equal(visibleFileRes[0]?.rule, 'raw-control');
  assert.equal(visibleFileRes[0]?.detail, '<input type="file"> (visible; use hidden/sr-only)');
  assert.equal(
    checkTsx(
      `const a = <input type="file" hidden />;
       const b = <input type="file" className="sr-only" />;
       const c = <input type="file" className="as-sr-only" />;
       const d = <input type="file" style={{ display: 'none' }} />;`,
      'features/demo.tsx',
    ).length,
    0,
  );

  // outline: none / 0 without vs with replacement focus ring
  const bareOutlineNone = checkCss('.btn:focus { outline: none; }', 'feature.css');
  assert.equal(bareOutlineNone[0]?.rule, 'focus-outline');
  const bareOutlineZero = checkCss('.btn:focus { outline: 0; }', 'feature.css');
  assert.equal(bareOutlineZero[0]?.rule, 'focus-outline');
  assert.equal(
    checkCss(
      '.btn:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--ui-ring); }',
      'feature.css',
    ).length,
    0,
  );
  assert.equal(
    checkCss(
      '.btn { outline: none; } .btn:focus-visible { border-color: var(--ui-ring); }',
      'feature.css',
    ).length,
    0,
  );
  assert.equal(
    checkCss(
      '.search input { outline: none; } .search:focus-within { border-color: var(--ui-ring); }',
      'feature.css',
    ).length,
    0,
  );
  assert.equal(
    checkCss(
      '.composer-box .composer-editor:focus, .composer-box .composer-editor:focus-visible { outline: 0; } .composer-box:focus-within { border-color: var(--ui-ring); }',
      'feature.css',
    ).length,
    0,
  );

  // Plugin control checks: select/radio/visible file are hard errors; checkbox/textarea are plugin-ratcheted
  const pluginViolations = checkPluginControls(
    `const a = <select><option>1</option></select>;
     const b = <input type="radio" name="x" />;
     const c = <input type="file" />;
     const d = <input type="file" style={{ display: 'none' }} />;
     const e = <input type="checkbox" />;
     const f = <textarea />;`,
  );
  assert.deepEqual(
    pluginViolations.map(({ detail, pluginRatchetBucket }) => [detail, pluginRatchetBucket]),
    [
      ['<select>', undefined],
      ['<input type="radio">', undefined],
      ['<input type="file"> (visible; use hidden/sr-only)', undefined],
      ['<input type="checkbox">', 'rawCheckbox'],
      ['<textarea>', 'rawTextarea'],
    ],
  );

  // Resting border/box-shadow must NOT suppress outline: none
  assert.equal(
    checkCss('.btn { outline: none; border: 1px solid var(--ui-border); }', 'feature.css')[0]?.rule,
    'focus-outline',
    'resting border must not suppress outline: none',
  );
  // Media-scoped :focus-visible must NOT clear top-level outline: none
  assert.equal(
    checkCss(
      '.btn { outline: none; } @media (max-width: 600px) { .btn:focus-visible { border-color: var(--ui-ring); } }',
      'feature.css',
    )[0]?.rule,
    'focus-outline',
    'media-scoped focus-visible must not clear top-level outline: none',
  );
  // Conditional sr-only on file input must be rejected
  assert.equal(
    checkTsx(
      `const f = <input type="file" className={open ? 'sr-only' : 'block'} />;`,
      'features/demo.tsx',
    )[0]?.rule,
    'raw-control',
    'conditional sr-only must not exempt file input',
  );
  // Arbitrary function calls and concatenated template tokens must NOT exempt file inputs
  assert.equal(
    checkTsx(
      `const f = <input type="file" className={maybeHide('sr-only')} />;`,
      'features/demo.tsx',
    )[0]?.rule,
    'raw-control',
    'arbitrary CallExpression must not exempt file input',
  );
  assert.equal(
    checkTsx(
      'const f = <input type="file" className={`sr-only${cond ? "" : "-not"}`} />;',
      'features/demo.tsx',
    )[0]?.rule,
    'raw-control',
    'concatenated template literal token must not exempt file input',
  );
  assert.deepEqual(
    checkTsx(
      `const f = <input type="file" className={cn('sr-only', extra)} />;`,
      'features/demo.tsx',
    ),
    [],
    'cn("sr-only", extra) should exempt hidden file input',
  );
  assert.deepEqual(
    checkTsx(
      'const f = <input type="file" className={`sr-only ${extra}`} />;',
      'features/demo.tsx',
    ),
    [],
    'whitespace-delimited sr-only in template literal should exempt hidden file input',
  );

  // Arbitrary pixel font sizes (hard error)
  const arbFontRes = checkTsx(
    `const a = <span className="text-[11px] sm:text-[12.5px] text-xs" />;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    arbFontRes.map(({ rule, detail }) => [rule, detail]),
    [
      ['raw-font-size', 'text-[11px]'],
      ['raw-font-size', 'sm:text-[12.5px]'],
    ],
  );

  // Native <button> missing explicit type (hard error)
  const buttonTypeRes = checkTsx(
    `const a = <button onClick={fn}>Click</button>;
     const b = <button type="button" onClick={fn}>Ok</button>;
     const c = <button type="submit">Send</button>;
     const d = <button {...props}>Spread</button>;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    buttonTypeRes.map(({ rule }) => rule),
    ['button-type'],
  );

  // Plugin line-limit, hex-color, rawCheckbox & rawTextarea ratchet checks
  assert.equal(countLines('a\nb\nc\n'), 3);
  assert.equal(countLines('a\nb\nc'), 3);
  assert.equal(countLines(''), 0);
  assert.equal(countHexColors('color: #fff; background: #1a2b3c; fill: url(#abc);'), 2);
  const pluginBase: PluginRatchetBudget = {
    largeFiles: { 'examples/plugins/demo/src/client/Big.tsx': 700 },
    hardcodedHexColors: { demo: 4 },
    rawCheckbox: { 'examples/plugins/demo/src/client/Form.tsx': 2 },
    rawTextarea: { 'examples/plugins/demo/src/client/Form.tsx': 1 },
  };
  assert.deepEqual(checkPluginRatchet(pluginBase, pluginBase), []);
  assert.ok(
    checkPluginRatchet(
      {
        largeFiles: {
          'examples/plugins/demo/src/client/Big.tsx': 701,
          'examples/plugins/demo/src/client/New.tsx': 605,
        },
        hardcodedHexColors: { demo: 5 },
        rawCheckbox: { 'examples/plugins/demo/src/client/Form.tsx': 3 },
        rawTextarea: { 'examples/plugins/demo/src/client/Form.tsx': 2 },
      },
      pluginBase,
    ).length === 5,
    'plugin ratchet must catch grown cap, new oversized file, added hex color, checkbox, and textarea',
  );
  assert.ok(
    checkPluginRatchet(
      {
        largeFiles: { 'examples/plugins/demo/src/client/Big.tsx': 680 },
        hardcodedHexColors: { demo: 2 },
        rawCheckbox: { 'examples/plugins/demo/src/client/Form.tsx': 1 },
        rawTextarea: {},
      },
      pluginBase,
    ).length === 4,
    'plugin ratchet must prompt tightening when file shrinks >= 10 lines or hex/control counts drop',
  );
  assert.ok(
    checkPluginRatchet(
      {
        largeFiles: {},
        hardcodedHexColors: { demo: 4 },
        rawCheckbox: { 'examples/plugins/demo/src/client/Form.tsx': 2 },
        rawTextarea: { 'examples/plugins/demo/src/client/Form.tsx': 1 },
      },
      pluginBase,
    ).some((e) => e.includes('remove it from scripts/checks/plugin-ratchet.json')),
    'plugin ratchet must prompt removal when file drops <= 600 lines',
  );
  // Tooltip guardrails: CSS pseudo-element tooltips, hand-rolled role="tooltip", and native title= ratchet
  assert.equal(
    checkCss('.tab::after { content: attr(aria-label); }', 'feature.css')[0]?.rule,
    'custom-tooltip',
  );
  assert.equal(
    checkCss('.tab::before { content: attr(data-tooltip); }', 'feature.css')[0]?.rule,
    'custom-tooltip',
  );
  assert.equal(
    checkCss('.editor::before { content: attr(data-placeholder); }', 'feature.css').length,
    0,
  );
  assert.equal(
    checkTsx(`const t = <span role="tooltip">Tip</span>;`, 'features/demo.tsx')[0]?.rule,
    'custom-tooltip',
  );
  assert.equal(
    checkTsx(`const t = <span role="tooltip">Tip</span>;`, 'components/ui/tooltip.tsx').length,
    0,
  );
  assert.equal(
    checkPluginControls(`const t = <span role="tooltip">Tip</span>;`)[0]?.rule,
    'custom-tooltip',
  );
  const nativeTitleRes = checkTsx(
    `import { Button } from '@components/ui/button';
     const a = <button type="button" title="Close">X</button>;
     const b = <Button title="Save">Save</Button>;
     const c = <iframe title="Preview" />;
     const d = <Card title="Section Heading" />;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    nativeTitleRes.map(({ rule, detail, tooltipRatchetBucket }) => [
      rule,
      detail,
      tooltipRatchetBucket,
    ]),
    [
      ['native-title', '<button title=...>', 'hostNativeTitle'],
      ['native-title', '<Button title=...>', 'hostNativeTitle'],
    ],
  );
  const pluginTitleRes = checkPluginControls(
    `const a = <span title="Tip">X</span>; const b = <iframe title="Frame" />;`,
  );
  assert.deepEqual(
    pluginTitleRes.map(({ rule, detail, tooltipRatchetBucket }) => [
      rule,
      detail,
      tooltipRatchetBucket,
    ]),
    [['native-title', '<span title=...>', 'pluginNativeTitle']],
  );
  const tooltipBase: TooltipRatchetBudget = {
    hostNativeTitle: { 'features/demo.tsx': 2 },
    pluginNativeTitle: { 'examples/plugins/demo/src/client/App.tsx': 1 },
  };
  assert.deepEqual(checkTooltipRatchet(tooltipBase, tooltipBase), []);
  assert.equal(
    checkTooltipRatchet(
      {
        hostNativeTitle: { 'features/demo.tsx': 3, 'features/new.tsx': 1 },
        pluginNativeTitle: { 'examples/plugins/demo/src/client/App.tsx': 2 },
      },
      tooltipBase,
    ).length,
    3,
  );
  assert.equal(
    checkTooltipRatchet(
      {
        hostNativeTitle: { 'features/demo.tsx': 1 },
        pluginNativeTitle: {},
      },
      tooltipBase,
    ).length,
    2,
  );

  // Overlay z-index guardrails: >= 40 raw z-index in CSS or Tailwind z-40/z-50/z-[N] must use --z-* tokens
  assert.equal(checkCss('.modal { z-index: 50; }', 'feature.css')[0]?.rule, 'hardcoded-z-index');
  assert.equal(
    checkCss('.local { z-index: 10; } .modal { z-index: var(--z-dialog); }', 'feature.css').length,
    0,
  );
  const zTsxRes = checkTsx(
    `const a = <div className="fixed z-50" />;
     const b = <div className="fixed z-[120]" />;
     const c = <div className="fixed z-(--z-toast) z-10 z-[5]" />;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    zTsxRes.map(({ rule }) => rule),
    ['hardcoded-z-index', 'hardcoded-z-index'],
  );

  console.log('UI semantics self-test passed.');
}
