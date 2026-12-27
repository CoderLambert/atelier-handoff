/**
 * @file 检查生产源码中的类型逃逸与未校验请求调用预算。
 * @implementation 复用共享只读 Babel AST 检查 server、shared、desktop、frontend/src 与 packages/markdown/src，统计非空断言、双重断言和 apiLegacy 调用，禁止 as never 并要求遗留预算随清理同步收紧，单文件语法错误显式报路径不吞掉其余检查。
 * @updated 2026-12-28T03:27:00+08:00
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

type Budget = z.infer<typeof budgetSchema>;
type Kind = keyof Budget;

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

async function collectEscapesWithErrors(
  repoRoot: string = root,
  snapshotOverride?: SourceSnapshot,
): Promise<{ escapes: Record<string, SourceEscapes>; parseErrors: string[] }> {
  const snapshot = snapshotOverride ?? createSourceSnapshot(repoRoot);
  const files = await snapshot.listFiles(sourceRoots, (rel) => isCheckedSource(rel));
  const escapes: Record<string, SourceEscapes> = {};
  const parseErrors: string[] = [];
  for (const entry of files) {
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
      escapes[entry.relPath] = counts;
    }
  }
  return { escapes, parseErrors };
}

export async function collectEscapes(): Promise<Record<string, SourceEscapes>> {
  const { escapes, parseErrors } = await collectEscapesWithErrors(root);
  if (parseErrors.length > 0) {
    throw new Error(parseErrors.join('\n'));
  }
  return escapes;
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
  console.log('Type safety self-test passed.');
}

export async function runTypeSafetyCheck(
  repoRoot: string = root,
  snapshotOverride?: SourceSnapshot,
): Promise<{ errors: string[]; summary: string }> {
  const { escapes, parseErrors } = await collectEscapesWithErrors(repoRoot, snapshotOverride);
  const budget = budgetSchema.parse(
    JSON.parse(await readFile(join(repoRoot, 'scripts/checks/type-safety-legacy.json'), 'utf8')),
  );
  const errors = [...parseErrors, ...checkBudget(escapes, budget)];
  return {
    errors,
    summary: `Type safety checked; ${Object.keys(budget.apiLegacy).length} files still use apiLegacy.`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runTypeSafetySelfTest();
  } else if (process.argv.includes('--inventory')) {
    const escapes = await collectEscapes();
    console.log(JSON.stringify(inventory(escapes), null, 2));
  } else {
    const { errors, summary } = await runTypeSafetyCheck(root);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(summary);
  }
}
