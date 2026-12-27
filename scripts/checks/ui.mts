/**
 * @file 检查前端与插件基础控件的主题、控件、焦点环、动效约定及插件行数与硬编码颜色棘轮。
 * @implementation 作为薄入口编排 scripts/checks/ui/ 子模块（types、tsx-checks、css-checks、self-test），保留全部历史具名导出及 --self-test / --inventory / --plugin-inventory CLI 行为。
 * @updated 2026-12-27T04:05:00-06:00
 */
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCss } from './ui/css-checks.mjs';
import { runUiSelfTest } from './ui/self-test.mjs';
import { checkPluginControls, checkTsx } from './ui/tsx-checks.mjs';
import {
  PLUGIN_LARGE_FILE_LIMIT,
  PLUGIN_RATCHET_TIGHTEN_DELTA,
  TOKEN_AND_SCROLLBAR_FILES,
  checkPluginRatchet,
  checkUiLegacyBudget,
  countHexColors,
  countLines,
  createEmptyLegacyBudget,
  pluginRatchetSchema,
  sortBudget,
  sortPluginRatchet,
  uiLegacySchema,
  type LegacyUiBucket,
  type PluginRatchetBudget,
  type UiLegacyBudget,
  type Violation,
} from './ui/types.mjs';

export {
  PLUGIN_LARGE_FILE_LIMIT,
  PLUGIN_RATCHET_TIGHTEN_DELTA,
  TOKEN_AND_SCROLLBAR_FILES,
  checkCss,
  checkPluginControls,
  checkPluginRatchet,
  checkTsx,
  checkUiLegacyBudget,
  countHexColors,
  countLines,
  createEmptyLegacyBudget,
  type LegacyUiBucket,
  type PluginRatchetBudget,
  type UiLegacyBudget,
  type Violation,
};

async function scanRepository(): Promise<{
  hardErrors: string[];
  legacyCounts: UiLegacyBudget;
  pluginRatchet: PluginRatchetBudget;
}> {
  const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
  const frontendRoot = join(repoRoot, 'frontend/src');
  const hardErrors: string[] = [];
  const legacyCounts = createEmptyLegacyBudget();
  const pluginRatchet: PluginRatchetBudget = { largeFiles: {}, hardcodedHexColors: {} };

  for (const entry of await readdir(frontendRoot, { recursive: true, withFileTypes: true })) {
    if (
      !entry.isFile() ||
      !/\.(tsx?|css)$/.test(entry.name) ||
      /\.(?:test|stories)\.tsx?$/.test(entry.name)
    )
      continue;
    const path = join(entry.parentPath, entry.name);
    const file = relative(frontendRoot, path).replaceAll('\\', '/');
    const source = await readFile(path, 'utf8');
    const violations = file.endsWith('.css') ? checkCss(source, file) : checkTsx(source, file);
    for (const violation of violations) {
      if (violation.legacyBucket) {
        const bucketMap = legacyCounts[violation.legacyBucket];
        bucketMap[file] = (bucketMap[file] ?? 0) + 1;
      } else {
        hardErrors.push(`${file}:${violation.line} ${violation.rule}: ${violation.detail}`);
      }
    }
  }

  const pluginsRoot = join(repoRoot, 'examples/plugins');
  for (const pluginEntry of await readdir(pluginsRoot, { withFileTypes: true })) {
    if (!pluginEntry.isDirectory()) continue;
    const pluginName = pluginEntry.name;
    const srcDir = join(pluginsRoot, pluginName, 'src');
    let entries;
    try {
      entries = await readdir(srcDir, { recursive: true, withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (
        !entry.isFile() ||
        !/\.(?:tsx?|css)$/.test(entry.name) ||
        /\.test\.(?:tsx?|css)$/.test(entry.name)
      )
        continue;
      const path = join(entry.parentPath, entry.name);
      const file = relative(repoRoot, path).replaceAll('\\', '/');
      const source = await readFile(path, 'utf8');
      const lines = countLines(source);
      if (lines > PLUGIN_LARGE_FILE_LIMIT) {
        pluginRatchet.largeFiles[file] = lines;
      }
      if (file.includes(`/src/client/`)) {
        const hexCount = countHexColors(source);
        if (hexCount > 0) {
          pluginRatchet.hardcodedHexColors[pluginName] =
            (pluginRatchet.hardcodedHexColors[pluginName] ?? 0) + hexCount;
        }
      }
      if (entry.name.endsWith('.tsx') && !/\.(?:spec|stories)\.tsx$/.test(entry.name)) {
        for (const violation of checkPluginControls(source)) {
          if (violation.legacyBucket) {
            const bucketMap = legacyCounts[violation.legacyBucket];
            bucketMap[file] = (bucketMap[file] ?? 0) + 1;
          } else {
            hardErrors.push(`${file}:${violation.line} ${violation.rule}: ${violation.detail}`);
          }
        }
      }
    }
  }

  return {
    hardErrors,
    legacyCounts: sortBudget(legacyCounts),
    pluginRatchet: sortPluginRatchet(pluginRatchet),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runUiSelfTest();
  } else {
    const { hardErrors, legacyCounts, pluginRatchet } = await scanRepository();
    if (process.argv.includes('--inventory')) {
      console.log(JSON.stringify(legacyCounts, null, 2));
    } else if (process.argv.includes('--plugin-inventory')) {
      console.log(JSON.stringify(pluginRatchet, null, 2));
    } else {
      const legacyUrl = new URL('./ui-legacy.json', import.meta.url);
      const budget = uiLegacySchema.parse(JSON.parse(await readFile(legacyUrl, 'utf8')));
      const pluginRatchetUrl = new URL('./plugin-ratchet.json', import.meta.url);
      const pluginBudget = pluginRatchetSchema.parse(
        JSON.parse(await readFile(pluginRatchetUrl, 'utf8')),
      );
      const errors = [
        ...hardErrors,
        ...checkUiLegacyBudget(legacyCounts, budget),
        ...checkPluginRatchet(pluginRatchet, pluginBudget),
      ];
      assert.equal(errors.length, 0, errors.join('\n'));
      console.log('UI semantics checked.');
    }
  }
}
