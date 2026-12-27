/**
 * @file 检查前端与插件基础控件的主题、控件、焦点环、动效约定及插件行数与硬编码颜色棘轮。
 * @implementation 作为薄入口编排 scripts/checks/ui/ 子模块（types、tsx-checks、css-checks、self-test），支持复用共享 SourceSnapshot 与隔离上报单文件语法错误，保留全部历史具名导出及 --self-test / --inventory / --plugin-inventory CLI 行为。
 * @updated 2026-12-28T03:27:00+08:00
 */
import assert from 'node:assert/strict';
import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SourceParseError, createSourceSnapshot, type SourceSnapshot } from './shared-snapshot.mjs';
import { checkCss } from './ui/css-checks.mjs';
import { runUiSelfTest } from './ui/self-test.mjs';
import {
  checkPluginControls,
  checkPluginControlsTree,
  checkTsx,
  checkTsxTree,
} from './ui/tsx-checks.mjs';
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
  runUiSelfTest,
  type LegacyUiBucket,
  type PluginRatchetBudget,
  type UiLegacyBudget,
  type Violation,
};

const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));

async function scanRepository(
  repoRoot: string = defaultRepoRoot,
  snapshotOverride?: SourceSnapshot,
): Promise<{
  hardErrors: string[];
  legacyCounts: UiLegacyBudget;
  pluginRatchet: PluginRatchetBudget;
}> {
  const snapshot = snapshotOverride ?? createSourceSnapshot(repoRoot);
  const hardErrors: string[] = [];
  const legacyCounts = createEmptyLegacyBudget();
  const pluginRatchet: PluginRatchetBudget = { largeFiles: {}, hardcodedHexColors: {} };

  const frontendFiles = await snapshot.listFiles(
    ['frontend/src'],
    (_rel, name) => /\.(tsx?|css)$/.test(name) && !/\.(?:test|stories)\.tsx?$/.test(name),
  );
  for (const entry of frontendFiles) {
    const file = entry.relPath.slice('frontend/src/'.length);
    let violations: Violation[];
    if (file.endsWith('.css')) {
      violations = checkCss(entry.content, file);
    } else {
      try {
        const tree = snapshot.parseAst(entry.relPath, entry.content);
        violations = checkTsxTree(tree, file);
      } catch (error) {
        if (error instanceof SourceParseError) {
          hardErrors.push(error.message);
          continue;
        }
        throw error;
      }
    }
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
  let pluginDirs: Dirent[];
  try {
    pluginDirs = await readdir(pluginsRoot, { withFileTypes: true });
  } catch {
    pluginDirs = [];
  }
  for (const pluginEntry of pluginDirs) {
    if (!pluginEntry.isDirectory()) continue;
    const pluginName = pluginEntry.name;
    const srcRelDir = `examples/plugins/${pluginName}/src`;
    let pluginFiles;
    try {
      pluginFiles = await snapshot.listFiles(
        [srcRelDir],
        (_rel, name) => /\.(?:tsx?|css)$/.test(name) && !/\.test\.(?:tsx?|css)$/.test(name),
      );
    } catch {
      continue;
    }
    for (const entry of pluginFiles) {
      const file = entry.relPath;
      const source = entry.content;
      const lines = countLines(source);
      if (lines > PLUGIN_LARGE_FILE_LIMIT) {
        pluginRatchet.largeFiles[file] = lines;
      }
      if (file.includes('/src/client/')) {
        const hexCount = countHexColors(source);
        if (hexCount > 0) {
          pluginRatchet.hardcodedHexColors[pluginName] =
            (pluginRatchet.hardcodedHexColors[pluginName] ?? 0) + hexCount;
        }
      }
      if (entry.name.endsWith('.tsx') && !/\.(?:spec|stories)\.tsx$/.test(entry.name)) {
        let pluginViolations: Violation[];
        try {
          const tree = snapshot.parseAst(file, source, { jsx: true });
          pluginViolations = checkPluginControlsTree(tree);
        } catch (error) {
          if (error instanceof SourceParseError) {
            hardErrors.push(error.message);
            continue;
          }
          throw error;
        }
        for (const violation of pluginViolations) {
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

export async function runUiCheck(
  repoRoot: string = defaultRepoRoot,
  snapshotOverride?: SourceSnapshot,
): Promise<{ errors: string[]; summary: string }> {
  const { hardErrors, legacyCounts, pluginRatchet } = await scanRepository(
    repoRoot,
    snapshotOverride,
  );
  const budget = uiLegacySchema.parse(
    JSON.parse(await readFile(join(repoRoot, 'scripts/checks/ui-legacy.json'), 'utf8')),
  );
  const pluginBudget = pluginRatchetSchema.parse(
    JSON.parse(await readFile(join(repoRoot, 'scripts/checks/plugin-ratchet.json'), 'utf8')),
  );
  const errors = [
    ...hardErrors,
    ...checkUiLegacyBudget(legacyCounts, budget),
    ...checkPluginRatchet(pluginRatchet, pluginBudget),
  ];
  return { errors, summary: 'UI semantics checked.' };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runUiSelfTest();
  } else if (process.argv.includes('--inventory')) {
    const { legacyCounts } = await scanRepository(defaultRepoRoot);
    console.log(JSON.stringify(legacyCounts, null, 2));
  } else if (process.argv.includes('--plugin-inventory')) {
    const { pluginRatchet } = await scanRepository(defaultRepoRoot);
    console.log(JSON.stringify(pluginRatchet, null, 2));
  } else {
    const { errors, summary } = await runUiCheck(defaultRepoRoot);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(summary);
  }
}
