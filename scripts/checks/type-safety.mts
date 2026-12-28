/**
 * @file 检查宿主与插件生产源码中的类型逃逸与未校验请求调用预算。
 * @implementation 复用共享只读 Babel AST 检查宿主（server、shared、desktop、frontend/src、packages/markdown/src，对照 type-safety-legacy.json）与插件（examples/plugins/<plugin>/src/，排除测试与 stories），对插件 as never 与 apiLegacy 零容忍，并将插件非空断言与双重断言独立记入 scripts/checks/plugin-ratchet.json 棘轮收紧。
 * @updated 2026-12-28T04:42:00-06:00
 */
import assert from 'node:assert/strict';
import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { z } from 'zod';
import { SourceParseError, createSourceSnapshot, type SourceSnapshot } from './shared-snapshot.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const sourceRoots: readonly string[] = [
  'server',
  'shared',
  'desktop',
  'frontend/src',
  'packages/markdown/src',
];

const budgetSchema = z.object({
  nonNullAssertions: z.record(z.string(), z.number().int().nonnegative()),
  doubleAssertions: z.record(z.string(), z.number().int().nonnegative()),
  apiLegacy: z.record(z.string(), z.number().int().nonnegative()),
});

const pluginTypeSafetyRatchetSchema = z.object({
  nonNullAssertions: z.record(z.string(), z.number().int().positive()).default({}),
  doubleAssertions: z.record(z.string(), z.number().int().positive()).default({}),
});

type Budget = z.infer<typeof budgetSchema>;
type Kind = keyof Budget;
export type PluginTypeSafetyBudget = z.infer<typeof pluginTypeSafetyRatchetSchema>;
type PluginRatchetKind = keyof PluginTypeSafetyBudget;

export interface SourceEscapes {
  nonNullAssertions: number;
  doubleAssertions: number;
  apiLegacy: number;
  asNever: number;
}

export function inspectTree(tree: t.File): SourceEscapes {
  const escapes: SourceEscapes = {
    nonNullAssertions: 0,
    doubleAssertions: 0,
    apiLegacy: 0,
    asNever: 0,
  };
  t.traverseFast(tree, (node) => {
    if (t.isTSNonNullExpression(node)) escapes.nonNullAssertions += 1;
    if (t.isTSAsExpression(node)) {
      if (t.isTSNeverKeyword(node.typeAnnotation)) escapes.asNever += 1;
      if (
        t.isTSAsExpression(node.expression) &&
        t.isTSUnknownKeyword(node.expression.typeAnnotation)
      ) {
        escapes.doubleAssertions += 1;
      }
    }
    if (t.isCallExpression(node) && t.isIdentifier(node.callee, { name: 'apiLegacy' })) {
      escapes.apiLegacy += 1;
    }
  });
  return escapes;
}

export function inspectSource(source: string, filename: string): SourceEscapes {
  const tree = parse(source, {
    sourceFilename: filename,
    sourceType: 'unambiguous',
    createImportExpressions: true,
    plugins: filename.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
  });
  return inspectTree(tree);
}

function isCheckedSource(file: string): boolean {
  if (/\.(?:test|spec)\.[cm]?[tj]sx?$/.test(file)) return false;
  if (file.endsWith('.d.ts')) return false;
  return /\.(?:ts|tsx|mts|cts)$/.test(file);
}

export function isCheckedPluginSource(file: string): boolean {
  if (!/^examples\/plugins\/[^/]+\/src\//.test(file)) return false;
  if (/\.(?:test|spec|stories)\.[cm]?[tj]sx?$/.test(file)) return false;
  if (file.endsWith('.d.ts')) return false;
  return /\.(?:ts|tsx|mts|cts)$/.test(file);
}

async function collectEscapesWithErrors(
  repoRoot: string = root,
  snapshotOverride?: SourceSnapshot,
): Promise<{
  hostEscapes: Record<string, SourceEscapes>;
  pluginEscapes: Record<string, SourceEscapes>;
  parseErrors: string[];
}> {
  const snapshot = snapshotOverride ?? createSourceSnapshot(repoRoot);
  const hostFiles = await snapshot.listFiles(sourceRoots, (rel) => isCheckedSource(rel));
  const hostEscapes: Record<string, SourceEscapes> = {};
  const pluginEscapes: Record<string, SourceEscapes> = {};
  const parseErrors: string[] = [];

  for (const entry of hostFiles) {
    let counts: SourceEscapes;
    try {
      counts = inspectTree(snapshot.parseAst(entry.relPath, entry.content));
    } catch (error) {
      if (error instanceof SourceParseError) {
        parseErrors.push(error.message);
        continue;
      }
      throw error;
    }
    if (counts.nonNullAssertions || counts.doubleAssertions || counts.apiLegacy || counts.asNever) {
      hostEscapes[entry.relPath] = counts;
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
    const srcRelDir = `examples/plugins/${pluginEntry.name}/src`;
    let pluginFiles;
    try {
      pluginFiles = await snapshot.listFiles([srcRelDir], (rel) => isCheckedPluginSource(rel));
    } catch {
      continue;
    }
    for (const entry of pluginFiles) {
      let counts: SourceEscapes;
      try {
        counts = inspectTree(
          snapshot.parseAst(entry.relPath, entry.content, { jsx: entry.relPath.endsWith('.tsx') }),
        );
      } catch (error) {
        if (error instanceof SourceParseError) {
          parseErrors.push(error.message);
          continue;
        }
        throw error;
      }
      if (
        counts.nonNullAssertions ||
        counts.doubleAssertions ||
        counts.apiLegacy ||
        counts.asNever
      ) {
        pluginEscapes[entry.relPath] = counts;
      }
    }
  }

  return { hostEscapes, pluginEscapes, parseErrors };
}

export async function collectEscapes(): Promise<Record<string, SourceEscapes>> {
  const { hostEscapes, parseErrors } = await collectEscapesWithErrors(root);
  if (parseErrors.length > 0) {
    throw new Error(parseErrors.join('\n'));
  }
  return hostEscapes;
}

function inventory(escapes: Record<string, SourceEscapes>): Budget {
  const result: Budget = { nonNullAssertions: {}, doubleAssertions: {}, apiLegacy: {} };
  for (const file of Object.keys(escapes).sort()) {
    const counts = escapes[file];
    if (!counts) continue;
    if (counts.nonNullAssertions) result.nonNullAssertions[file] = counts.nonNullAssertions;
    if (counts.doubleAssertions) result.doubleAssertions[file] = counts.doubleAssertions;
    if (counts.apiLegacy) result.apiLegacy[file] = counts.apiLegacy;
  }
  return result;
}

function pluginInventory(escapes: Record<string, SourceEscapes>): PluginTypeSafetyBudget {
  const result: PluginTypeSafetyBudget = { nonNullAssertions: {}, doubleAssertions: {} };
  for (const file of Object.keys(escapes).sort()) {
    const counts = escapes[file];
    if (!counts) continue;
    if (counts.nonNullAssertions) result.nonNullAssertions[file] = counts.nonNullAssertions;
    if (counts.doubleAssertions) result.doubleAssertions[file] = counts.doubleAssertions;
  }
  return result;
}

export function checkBudget(escapes: Record<string, SourceEscapes>, budget: Budget): string[] {
  const errors: string[] = [];
  const kinds = Object.keys(budget) as Kind[];

  for (const [file, counts] of Object.entries(escapes)) {
    if (counts.asNever > 0) {
      errors.push(`${file}: "as never" is forbidden; narrow the value with a guard instead.`);
    }
    for (const kind of kinds) {
      const actual = counts[kind];
      const allowed = budget[kind][file] ?? 0;
      if (actual > allowed) {
        errors.push(
          `${file}: ${kind} grew from ${allowed} to ${actual}; add a validated model instead of new debt.`,
        );
      }
    }
  }

  for (const kind of kinds) {
    for (const [file, allowed] of Object.entries(budget[kind])) {
      const actual = escapes[file]?.[kind] ?? 0;
      if (actual < allowed) {
        errors.push(
          `${file}: ${kind} shrank from ${allowed} to ${actual}; tighten scripts/checks/type-safety-legacy.json (run with --inventory).`,
        );
      }
    }
  }

  return errors;
}

export function checkPluginTypeSafetyBudget(
  escapes: Record<string, SourceEscapes>,
  budget: PluginTypeSafetyBudget,
): string[] {
  const errors: string[] = [];
  const kinds: readonly PluginRatchetKind[] = ['nonNullAssertions', 'doubleAssertions'];

  for (const [file, counts] of Object.entries(escapes)) {
    if (counts.asNever > 0) {
      errors.push(
        `${file}: "as never" is forbidden in plugins; narrow the value with a guard instead.`,
      );
    }
    if (counts.apiLegacy > 0) {
      errors.push(`${file}: "apiLegacy" is forbidden in plugins.`);
    }
    for (const kind of kinds) {
      const actual = counts[kind];
      const allowed = budget[kind][file] ?? 0;
      if (actual > allowed) {
        errors.push(
          `${file}: ${kind} grew from ${allowed} to ${actual}; narrow types instead of adding debt to scripts/checks/plugin-ratchet.json.`,
        );
      }
    }
  }

  for (const kind of kinds) {
    for (const [file, allowed] of Object.entries(budget[kind])) {
      const actual = escapes[file]?.[kind] ?? 0;
      if (actual < allowed) {
        errors.push(
          `${file}: ${kind} shrank from ${allowed} to ${actual}; tighten scripts/checks/plugin-ratchet.json (run with --plugin-inventory).`,
        );
      }
    }
  }

  return errors;
}

export function runTypeSafetySelfTest(): void {
  assert.ok(
    sourceRoots.includes('packages/markdown/src'),
    'sourceRoots must include packages/markdown/src',
  );
  const sample = inspectSource(
    `const a = foo!;
     const b = bar as unknown as string;
     const c = baz as never;
     const d = apiLegacy('/old');`,
    'sample.ts',
  );
  assert.deepEqual(sample, {
    nonNullAssertions: 1,
    doubleAssertions: 1,
    apiLegacy: 1,
    asNever: 1,
  });

  const baseBudget = {
    nonNullAssertions: { 'a.ts': 2 },
    doubleAssertions: {},
    apiLegacy: {},
  };
  assert.ok(
    checkBudget(
      { 'a.ts': { nonNullAssertions: 3, doubleAssertions: 0, apiLegacy: 0, asNever: 0 } },
      baseBudget,
    ).some((e) => e.includes('nonNullAssertions grew from 2 to 3')),
  );
  assert.ok(
    checkBudget(
      { 'a.ts': { nonNullAssertions: 1, doubleAssertions: 0, apiLegacy: 0, asNever: 0 } },
      baseBudget,
    ).some((e) => e.includes('nonNullAssertions shrank from 2 to 1')),
  );
  assert.ok(
    checkBudget(
      { 'a.ts': { nonNullAssertions: 2, doubleAssertions: 0, apiLegacy: 0, asNever: 1 } },
      baseBudget,
    ).some((e) => e.includes('"as never" is forbidden')),
  );
  assert.deepEqual(
    checkBudget(
      { 'a.ts': { nonNullAssertions: 2, doubleAssertions: 0, apiLegacy: 0, asNever: 0 } },
      baseBudget,
    ),
    [],
  );

  // Plugin ratchet & zero-tolerance checks
  const pluginBudget: PluginTypeSafetyBudget = {
    nonNullAssertions: { 'examples/plugins/demo/src/a.ts': 2 },
    doubleAssertions: { 'examples/plugins/demo/src/b.ts': 1 },
  };
  assert.ok(
    checkPluginTypeSafetyBudget(
      {
        'examples/plugins/demo/src/a.ts': {
          nonNullAssertions: 2,
          doubleAssertions: 0,
          apiLegacy: 1,
          asNever: 1,
        },
        'examples/plugins/demo/src/b.ts': {
          nonNullAssertions: 0,
          doubleAssertions: 1,
          apiLegacy: 0,
          asNever: 0,
        },
      },
      pluginBudget,
    ).length === 2,
    'plugin check must reject as never and apiLegacy immediately',
  );
  assert.ok(
    checkPluginTypeSafetyBudget(
      {
        'examples/plugins/demo/src/a.ts': {
          nonNullAssertions: 3,
          doubleAssertions: 0,
          apiLegacy: 0,
          asNever: 0,
        },
      },
      pluginBudget,
    ).length === 2,
    'plugin check must catch nonNull growth and doubleAssertion shrink',
  );
  console.log('Type safety self-test passed.');
}

export async function runTypeSafetyCheck(
  repoRoot: string = root,
  snapshotOverride?: SourceSnapshot,
): Promise<{ errors: string[]; summary: string }> {
  const { hostEscapes, pluginEscapes, parseErrors } = await collectEscapesWithErrors(
    repoRoot,
    snapshotOverride,
  );
  const budget = budgetSchema.parse(
    JSON.parse(await readFile(join(repoRoot, 'scripts/checks/type-safety-legacy.json'), 'utf8')),
  );
  const pluginBudget = pluginTypeSafetyRatchetSchema.parse(
    JSON.parse(await readFile(join(repoRoot, 'scripts/checks/plugin-ratchet.json'), 'utf8')),
  );
  const errors = [
    ...parseErrors,
    ...checkBudget(hostEscapes, budget),
    ...checkPluginTypeSafetyBudget(pluginEscapes, pluginBudget),
  ];
  return {
    errors,
    summary: `Type safety checked; ${Object.keys(budget.apiLegacy).length} files still use apiLegacy.`,
  };
}

export async function buildMergedPluginTypeSafetyInventory(
  repoRoot: string = root,
): Promise<Record<string, unknown>> {
  const { pluginEscapes, parseErrors } = await collectEscapesWithErrors(repoRoot);
  assert.equal(parseErrors.length, 0, parseErrors.join('\n'));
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
    ...pluginInventory(pluginEscapes),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runTypeSafetySelfTest();
  } else if (process.argv.includes('--inventory')) {
    const escapes = await collectEscapes();
    console.log(JSON.stringify(inventory(escapes), null, 2));
  } else if (process.argv.includes('--plugin-inventory')) {
    console.log(JSON.stringify(await buildMergedPluginTypeSafetyInventory(root), null, 2));
  } else {
    const { errors, summary } = await runTypeSafetyCheck(root);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(summary);
  }
}
