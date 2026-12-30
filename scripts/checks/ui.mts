/**
 * @file 检查前端与插件基础控件的主题、控件、焦点环、动效约定及插件行数、硬编码颜色与原生控件棘轮。
 * @implementation 作为薄入口编排 scripts/checks/ui/ 子模块（types、tsx-checks、css-checks、self-test），支持复用共享 SourceSnapshot 与隔离上报单文件语法错误，宿主规则零容忍，插件行数/硬编码颜色/原生 checkbox/textarea 统一记入 scripts/checks/plugin-ratchet.json。
 * @updated 2026-12-29T21:45:00-08:00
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
  checkTooltipRatchet,
  countHexColors,
  countLines,
  pluginRatchetSchema,
  sortPluginRatchet,
  sortTooltipRatchet,
  tooltipRatchetSchema,
  type PluginControlRatchetBucket,
  type PluginRatchetBudget,
  type TooltipRatchetBudget,
  type Violation,
} from './ui/types.mjs';

export {
  PLUGIN_LARGE_FILE_LIMIT,
  PLUGIN_RATCHET_TIGHTEN_DELTA,
  TOKEN_AND_SCROLLBAR_FILES,
  checkCss,
  checkPluginControls,
  checkPluginRatchet,
  checkTooltipRatchet,
  checkTsx,
  countHexColors,
  countLines,
  runUiSelfTest,
  type PluginControlRatchetBucket,
  type PluginRatchetBudget,
  type TooltipRatchetBudget,
  type Violation,
};

const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));

async function scanRepository(
  repoRoot: string = defaultRepoRoot,
  snapshotOverride?: SourceSnapshot,
): Promise<{
  hardErrors: string[];
  pluginRatchet: PluginRatchetBudget;
  tooltipRatchet: TooltipRatchetBudget;
}> {
  const snapshot = snapshotOverride ?? createSourceSnapshot(repoRoot);
  const hardErrors: string[] = [];
  const pluginRatchet: PluginRatchetBudget = {
    largeFiles: {},
    hardcodedHexColors: {},
    rawCheckbox: {},
    rawTextarea: {},
  };
  const tooltipRatchet: TooltipRatchetBudget = {
    hostNativeTitle: {},
    pluginNativeTitle: {},
  };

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
      if (violation.tooltipRatchetBucket) {
        const bucketMap = tooltipRatchet[violation.tooltipRatchetBucket];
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
        (_rel, name) =>
          /\.(?:tsx?|css)$/.test(name) && !/\.(?:test|spec|stories)\.(?:tsx?|css)$/.test(name),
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
          if (violation.pluginRatchetBucket) {
            const bucketMap = pluginRatchet[violation.pluginRatchetBucket];
            bucketMap[file] = (bucketMap[file] ?? 0) + 1;
          } else if (violation.tooltipRatchetBucket) {
            const bucketMap = tooltipRatchet[violation.tooltipRatchetBucket];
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
    pluginRatchet: sortPluginRatchet(pluginRatchet),
    tooltipRatchet: sortTooltipRatchet(tooltipRatchet),
  };
}

export async function runUiCheck(
  repoRoot: string = defaultRepoRoot,
  snapshotOverride?: SourceSnapshot,
): Promise<{ errors: string[]; summary: string }> {
  const { hardErrors, pluginRatchet, tooltipRatchet } = await scanRepository(
    repoRoot,
    snapshotOverride,
  );
  const pluginBudget = pluginRatchetSchema.parse(
    JSON.parse(await readFile(join(repoRoot, 'scripts/checks/plugin-ratchet.json'), 'utf8')),
  );
  const tooltipBudget = tooltipRatchetSchema.parse(
    JSON.parse(await readFile(join(repoRoot, 'scripts/checks/ui-tooltip-ratchet.json'), 'utf8')),
  );
  const errors = [
    ...hardErrors,
    ...checkPluginRatchet(pluginRatchet, pluginBudget),
    ...checkTooltipRatchet(tooltipRatchet, tooltipBudget),
  ];
  return { errors, summary: 'UI semantics checked.' };
}

export async function buildMergedUiPluginInventory(
  repoRoot: string = defaultRepoRoot,
): Promise<Record<string, unknown>> {
  const { pluginRatchet } = await scanRepository(repoRoot);
  let existing: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(
      await readFile(join(repoRoot, 'scripts/checks/plugin-ratchet.json'), 'utf8'),
    );
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      existing = { ...parsed };
    }
  } catch {
    // Missing or unreadable existing file starts from an empty baseline object.
  }
  return {
    ...existing,
    ...pluginRatchet,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runUiSelfTest();
  } else if (process.argv.includes('--plugin-inventory')) {
    console.log(JSON.stringify(await buildMergedUiPluginInventory(defaultRepoRoot), null, 2));
  } else if (process.argv.includes('--tooltip-inventory')) {
    const { tooltipRatchet } = await scanRepository(defaultRepoRoot);
    console.log(JSON.stringify(tooltipRatchet, null, 2));
  } else {
    const { errors, summary } = await runUiCheck(defaultRepoRoot);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(summary);
  }
}
