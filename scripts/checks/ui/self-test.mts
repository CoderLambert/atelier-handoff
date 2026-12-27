/**
 * @file 提供 UI 静态检查器的自测套件。
 * @implementation 断言 TSX 控件/颜色/字号/button type、CSS 焦点环/旧令牌/滚动条、隐藏 file 输入判定以及双向棘轮和插件棘轮规则。
 * @updated 2026-12-27T04:05:00-06:00
 */
import assert from 'node:assert/strict';
import { checkCss } from './css-checks.mjs';
import { checkPluginControls, checkTsx } from './tsx-checks.mjs';
import {
  checkPluginRatchet,
  checkUiLegacyBudget,
  countHexColors,
  countLines,
  createEmptyLegacyBudget,
  type PluginRatchetBudget,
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
  // Raw controls: text, textarea, checkbox (ratcheted), radio (ratcheted), visible file (ratcheted)
  const rawControlRes = checkTsx(
    `const a = <input type="text" />; const b = <textarea />; const c = <input type="checkbox" />;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    rawControlRes.map(({ rule, legacyBucket }) => [rule, legacyBucket]),
    [
      ['raw-control', undefined],
      ['raw-control', undefined],
      ['raw-control', 'rawCheckbox'],
    ],
  );
  assert.equal(checkTsx(`const a = <input />;`, 'components/ui/input.tsx').length, 0);
  assert.equal(checkCss('.meta { font-size: 11.5px; }', 'feature.css')[0]?.rule, 'raw-font-size');
  assert.equal(checkCss('.meta { color: var(--muted); }', 'feature.css')[0]?.rule, 'legacy-token');

  // Radio input banned
  const radioRes = checkTsx(`const r = <input type="radio" name="a" />;`, 'features/demo.tsx');
  assert.equal(radioRes[0]?.rule, 'raw-control');
  assert.equal(radioRes[0]?.legacyBucket, 'rawRadio');

  // File input: visible banned, hidden / sr-only / *-sr-only / display:none allowed
  const visibleFileRes = checkTsx(`const f = <input type="file" />;`, 'features/demo.tsx');
  assert.equal(visibleFileRes[0]?.rule, 'raw-control');
  assert.equal(visibleFileRes[0]?.legacyBucket, 'rawFile');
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
  assert.equal(bareOutlineNone[0]?.legacyBucket, 'focusOutlineNone');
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

  // Plugin basic control checks
  const pluginViolations = checkPluginControls(
    `const a = <select><option>1</option></select>;
     const b = <input type="radio" name="x" />;
     const c = <input type="file" />;
     const d = <input type="file" style={{ display: 'none' }} />;`,
  );
  assert.deepEqual(
    pluginViolations.map(({ detail, legacyBucket }) => [detail, legacyBucket]),
    [
      ['<select>', 'pluginRawSelect'],
      ['<input type="radio">', undefined],
      ['<input type="file"> (visible; use hidden/sr-only)', undefined],
    ],
  );

  // Only-shrink ratchet checks
  const base = createEmptyLegacyBudget();
  base.rawCheckbox['a.tsx'] = 2;
  const grown = createEmptyLegacyBudget();
  grown.rawCheckbox['a.tsx'] = 3;
  assert.ok(
    checkUiLegacyBudget(grown, base).some((e) => e.includes('rawCheckbox grew from 2 to 3')),
  );
  const shrunk = createEmptyLegacyBudget();
  shrunk.rawCheckbox['a.tsx'] = 1;
  assert.ok(
    checkUiLegacyBudget(shrunk, base).some((e) => e.includes('rawCheckbox shrank from 2 to 1')),
  );
  const exact = createEmptyLegacyBudget();
  exact.rawCheckbox['a.tsx'] = 2;
  assert.deepEqual(checkUiLegacyBudget(exact, base), []);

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

  // Arbitrary pixel font sizes (ratcheted)
  const arbFontRes = checkTsx(
    `const a = <span className="text-[11px] sm:text-[12.5px] text-xs" />;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    arbFontRes.map(({ rule, detail, legacyBucket }) => [rule, detail, legacyBucket]),
    [
      ['raw-font-size', 'text-[11px]', 'arbitraryFontSize'],
      ['raw-font-size', 'sm:text-[12.5px]', 'arbitraryFontSize'],
    ],
  );

  // Native <button> missing explicit type (ratcheted)
  const buttonTypeRes = checkTsx(
    `const a = <button onClick={fn}>Click</button>;
     const b = <button type="button" onClick={fn}>Ok</button>;
     const c = <button type="submit">Send</button>;
     const d = <button {...props}>Spread</button>;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    buttonTypeRes.map(({ rule, legacyBucket }) => [rule, legacyBucket]),
    [['button-type', 'buttonMissingType']],
  );
  // Plugin line-limit & hex-color ratchet checks
  assert.equal(countLines('a\nb\nc\n'), 3);
  assert.equal(countLines('a\nb\nc'), 3);
  assert.equal(countLines(''), 0);
  assert.equal(countHexColors('color: #fff; background: #1a2b3c; fill: url(#abc);'), 2);
  const pluginBase: PluginRatchetBudget = {
    largeFiles: { 'examples/plugins/demo/src/client/Big.tsx': 700 },
    hardcodedHexColors: { demo: 4 },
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
      },
      pluginBase,
    ).length === 3,
    'plugin ratchet must catch grown cap, new oversized file, and added hex color',
  );
  assert.ok(
    checkPluginRatchet(
      {
        largeFiles: { 'examples/plugins/demo/src/client/Big.tsx': 680 },
        hardcodedHexColors: { demo: 2 },
      },
      pluginBase,
    ).length === 2,
    'plugin ratchet must prompt tightening when file shrinks >= 10 lines or hex count drops',
  );
  assert.ok(
    checkPluginRatchet({ largeFiles: {}, hardcodedHexColors: { demo: 4 } }, pluginBase).some((e) =>
      e.includes('remove it from scripts/checks/plugin-ratchet.json'),
    ),
    'plugin ratchet must prompt removal when file drops <= 600 lines',
  );
  console.log('UI semantics self-test passed.');
}
