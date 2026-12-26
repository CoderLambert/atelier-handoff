/**
 * @file 检查生产源码中的类型逃逸与未校验请求调用预算。
 * @implementation 解析 server、shared、desktop、frontend/src 与 packages/markdown/src，统计非空断言、双重断言和 apiLegacy 调用，禁止 as never 并要求遗留预算随清理同步收紧。
 * @updated 2026-12-25T20:15:00-08:00
 */
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { z } from 'zod';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const sourceRoots: readonly string[] = [
  'server',
  'shared',
  'desktop',
  'frontend/src',
  'packages/markdown/src',
];
const budgetUrl = new URL('./type-safety-legacy.json', import.meta.url);

const budgetSchema = z.object({
  nonNullAssertions: z.record(z.string(), z.number().int().nonnegative()),
  doubleAssertions: z.record(z.string(), z.number().int().nonnegative()),
  apiLegacy: z.record(z.string(), z.number().int().nonnegative()),
});

type Budget = z.infer<typeof budgetSchema>;
type Kind = keyof Budget;

export interface SourceEscapes {
  nonNullAssertions: number;
  doubleAssertions: number;
  apiLegacy: number;
  asNever: number;
}

export function inspectSource(source: string, filename: string): SourceEscapes {
  const tree = parse(source, {
    sourceFilename: filename,
    sourceType: 'unambiguous',
    plugins: filename.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
  });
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

function isCheckedSource(file: string): boolean {
  if (/\.(?:test|spec)\.[cm]?[tj]sx?$/.test(file)) return false;
  if (file.endsWith('.d.ts')) return false;
  return /\.(?:ts|tsx|mts|cts)$/.test(file);
}

async function sources(): Promise<Array<{ file: string; path: string }>> {
  const result: Array<{ file: string; path: string }> = [];
  for (const dir of sourceRoots) {
    for (const entry of await readdir(join(root, dir), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      const file = relative(root, path).split('\\').join('/');
      if (isCheckedSource(file)) result.push({ file, path });
    }
  }
  return result.sort((a, b) => a.file.localeCompare(b.file));
}

export async function collectEscapes(): Promise<Record<string, SourceEscapes>> {
  const result: Record<string, SourceEscapes> = {};
  for (const { file, path } of await sources()) {
    const escapes = inspectSource(await readFile(path, 'utf8'), file);
    if (
      escapes.nonNullAssertions ||
      escapes.doubleAssertions ||
      escapes.apiLegacy ||
      escapes.asNever
    ) {
      result[file] = escapes;
    }
  }
  return result;
}

function inventory(escapes: Record<string, SourceEscapes>): Budget {
  const result: Budget = { nonNullAssertions: {}, doubleAssertions: {}, apiLegacy: {} };
  for (const [file, counts] of Object.entries(escapes)) {
    if (counts.nonNullAssertions) result.nonNullAssertions[file] = counts.nonNullAssertions;
    if (counts.doubleAssertions) result.doubleAssertions[file] = counts.doubleAssertions;
    if (counts.apiLegacy) result.apiLegacy[file] = counts.apiLegacy;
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

function runSelfTest(): void {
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
  console.log('Type safety self-test passed.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runSelfTest();
  } else {
    const escapes = await collectEscapes();
    if (process.argv.includes('--inventory')) {
      console.log(JSON.stringify(inventory(escapes), null, 2));
    } else {
      const budget = budgetSchema.parse(JSON.parse(await readFile(budgetUrl, 'utf8')));
      const errors = checkBudget(escapes, budget);
      assert.equal(errors.length, 0, errors.join('\n'));
      console.log(
        `Type safety checked; ${Object.keys(budget.apiLegacy).length} files still use apiLegacy.`,
      );
    }
  }
}
