/**
 * @file 机械拦截全仓死代码（未引用文件、未用导出、未用类型与重复导出）的零噪声棘轮门禁。
 * @implementation 调用本地 knip 二进制以 JSON 报告模式扫描宿主代码（knip.json），经 Zod 校验后与 scripts/checks/knip-ratchet.json 逐文件比对：任何新增孤儿文件或计数上升立即红灯，债务下降时要求通过 --update-ratchet 同步收紧基线；--update-ratchet 默认拒绝基线上升（需显式 --allow-increase 放行），支持 AbortSignal 与 SIGINT/SIGTERM 级联终止子进程，并内置 --self-test 回归自测。
 * @updated 2026-12-30T00:46:00-08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';

const execFileAsync = promisify(execFile);
const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));
const KNIP_RATCHET_REL = 'scripts/checks/knip-ratchet.json';

const knipIssueItemSchema = z.object({
  file: z.string(),
  files: z.array(z.unknown()).default([]),
  exports: z.array(z.unknown()).default([]),
  types: z.array(z.unknown()).default([]),
  duplicates: z.array(z.unknown()).default([]),
});

const knipJsonReportSchema = z.object({
  issues: z.array(knipIssueItemSchema),
});

const knipRatchetSchema = z.object({
  unusedFiles: z.array(z.string()),
  unusedExports: z.record(z.string(), z.number().int().positive()),
  unusedTypes: z.record(z.string(), z.number().int().positive()),
  duplicates: z.record(z.string(), z.number().int().positive()),
});

export type KnipRatchet = z.infer<typeof knipRatchetSchema>;
export type KnipSnapshot = KnipRatchet;

export interface KnipEvaluation {
  readonly errors: readonly string[];
  readonly summary: string;
}

export interface KnipRatchetDiff {
  readonly increases: readonly string[];
  readonly decreases: readonly string[];
  readonly summary: string;
}

export interface RunKnipCheckOptions {
  readonly updateRatchet?: boolean;
  readonly allowIncrease?: boolean;
  readonly signal?: AbortSignal;
  readonly executeKnip?: (repoRoot: string, signal?: AbortSignal) => Promise<string>;
}

type CountCategory = 'unusedExports' | 'unusedTypes' | 'duplicates';

const COUNT_CATEGORIES: readonly CountCategory[] = ['unusedExports', 'unusedTypes', 'duplicates'];

function normalizePath(filePath: string): string {
  return filePath.replaceAll('\\', '/');
}

function sortRecord(input: Record<string, number>): Record<string, number> {
  const sorted: Record<string, number> = {};
  for (const key of Object.keys(input).sort()) {
    const val = input[key];
    if (val !== undefined && val > 0) {
      sorted[key] = val;
    }
  }
  return sorted;
}

function normalizeRecordPaths(input: Record<string, number>): Record<string, number> {
  const normalized: Record<string, number> = {};
  for (const [key, val] of Object.entries(input)) {
    const normKey = normalizePath(key);
    normalized[normKey] = (normalized[normKey] ?? 0) + val;
  }
  return sortRecord(normalized);
}

function sumValues(record: Record<string, number>): number {
  return Object.values(record).reduce((a, b) => a + b, 0);
}

function formatSnapshotSummary(snapshot: KnipSnapshot): string {
  return (
    `unusedFiles=${snapshot.unusedFiles.length}, ` +
    `unusedExports=${sumValues(snapshot.unusedExports)}, ` +
    `unusedTypes=${sumValues(snapshot.unusedTypes)}, ` +
    `duplicates=${sumValues(snapshot.duplicates)}`
  );
}

function readExecField(error: unknown, key: string): unknown {
  if (typeof error !== 'object' || error === null || !(key in error)) {
    return undefined;
  }
  return Reflect.get(error, key);
}

export function extractKnipExecStdout(error: unknown): string {
  const code = readExecField(error, 'code');
  const killed = readExecField(error, 'killed');
  const signal = readExecField(error, 'signal');
  const stdout = readExecField(error, 'stdout');
  const stderr = readExecField(error, 'stderr');
  const message = readExecField(error, 'message');

  // Knip exits with code 1 when issues are reported; stdout still carries the JSON payload.
  const isNormalIssueExit =
    code === 1 && killed !== true && (signal === undefined || signal === null);
  if (isNormalIssueExit && typeof stdout === 'string' && stdout.trim().startsWith('{')) {
    return stdout;
  }

  const stderrText = typeof stderr === 'string' ? stderr.trim() : '';
  const messageText = typeof message === 'string' ? message.trim() : '';
  const exitMeta = [
    code !== undefined ? `code=${String(code)}` : undefined,
    signal !== undefined && signal !== null ? `signal=${String(signal)}` : undefined,
    killed === true ? 'killed=true' : undefined,
  ]
    .filter((part): part is string => part !== undefined)
    .join(', ');
  const detail = stderrText || messageText || String(error);
  throw new Error(`Failed to execute knip${exitMeta ? ` (${exitMeta})` : ''}: ${detail}`);
}

export function parseKnipJsonReport(rawJson: string): KnipSnapshot {
  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawJson);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid knip JSON output: ${message}`);
  }

  const validated = knipJsonReportSchema.safeParse(parsedUnknown);
  if (!validated.success) {
    throw new Error(`Invalid knip JSON schema: ${validated.error.message}`);
  }

  const unusedFiles = new Set<string>();
  const unusedExports: Record<string, number> = {};
  const unusedTypes: Record<string, number> = {};
  const duplicates: Record<string, number> = {};

  for (const issue of validated.data.issues) {
    const file = normalizePath(issue.file);
    if (issue.files.length > 0) {
      unusedFiles.add(file);
    }
    if (issue.exports.length > 0) {
      unusedExports[file] = (unusedExports[file] ?? 0) + issue.exports.length;
    }
    if (issue.types.length > 0) {
      unusedTypes[file] = (unusedTypes[file] ?? 0) + issue.types.length;
    }
    if (issue.duplicates.length > 0) {
      duplicates[file] = (duplicates[file] ?? 0) + issue.duplicates.length;
    }
  }

  return {
    unusedFiles: [...unusedFiles].sort(),
    unusedExports: sortRecord(unusedExports),
    unusedTypes: sortRecord(unusedTypes),
    duplicates: sortRecord(duplicates),
  };
}

export function parseKnipRatchet(rawJson: string): KnipRatchet {
  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawJson);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid ${KNIP_RATCHET_REL}: ${message}`);
  }

  const validated = knipRatchetSchema.safeParse(parsedUnknown);
  if (!validated.success) {
    throw new Error(`Invalid ${KNIP_RATCHET_REL}: ${validated.error.message}`);
  }

  return {
    unusedFiles: [...new Set(validated.data.unusedFiles.map(normalizePath))].sort(),
    unusedExports: normalizeRecordPaths(validated.data.unusedExports),
    unusedTypes: normalizeRecordPaths(validated.data.unusedTypes),
    duplicates: normalizeRecordPaths(validated.data.duplicates),
  };
}

export function diffKnipRatchets(previous: KnipRatchet, next: KnipRatchet): KnipRatchetDiff {
  const increases: string[] = [];
  const decreases: string[] = [];

  const prevFiles = new Set(previous.unusedFiles);
  const nextFiles = new Set(next.unusedFiles);

  for (const file of next.unusedFiles) {
    if (!prevFiles.has(file)) {
      increases.push(`[knip:unusedFiles] + ${file}`);
    }
  }
  for (const file of previous.unusedFiles) {
    if (!nextFiles.has(file)) {
      decreases.push(`[knip:unusedFiles] - ${file}`);
    }
  }

  for (const category of COUNT_CATEGORIES) {
    const prevMap = previous[category];
    const nextMap = next[category];
    const allFiles = new Set([...Object.keys(prevMap), ...Object.keys(nextMap)]);
    for (const file of [...allFiles].sort()) {
      const prevCount = prevMap[file] ?? 0;
      const nextCount = nextMap[file] ?? 0;
      if (nextCount > prevCount) {
        increases.push(`[knip:${category}] ${file}: ${prevCount} -> ${nextCount}`);
      } else if (nextCount < prevCount) {
        decreases.push(`[knip:${category}] ${file}: ${prevCount} -> ${nextCount}`);
      }
    }
  }

  const summary =
    `unusedFiles ${previous.unusedFiles.length}->${next.unusedFiles.length}, ` +
    `unusedExports ${sumValues(previous.unusedExports)}->${sumValues(next.unusedExports)}, ` +
    `unusedTypes ${sumValues(previous.unusedTypes)}->${sumValues(next.unusedTypes)}, ` +
    `duplicates ${sumValues(previous.duplicates)}->${sumValues(next.duplicates)}`;

  return { increases, decreases, summary };
}

export function evaluateKnipRatchet(actual: KnipSnapshot, ratchet: KnipRatchet): KnipEvaluation {
  const errors: string[] = [];

  const actualFiles = new Set(actual.unusedFiles);
  const ratchetFiles = new Set(ratchet.unusedFiles);

  for (const file of actual.unusedFiles) {
    if (!ratchetFiles.has(file)) {
      errors.push(`[knip:unusedFiles] New unreferenced file detected: ${file}`);
    }
  }
  for (const file of ratchet.unusedFiles) {
    if (!actualFiles.has(file)) {
      errors.push(
        `[knip:unusedFiles] Stale ratchet entry (file is now referenced or removed): ${file}. Tighten baseline with \`npm run check:knip:update\`.`,
      );
    }
  }

  for (const category of COUNT_CATEGORIES) {
    const actualMap = actual[category];
    const ratchetMap = ratchet[category];
    const allFiles = new Set([...Object.keys(actualMap), ...Object.keys(ratchetMap)]);
    for (const file of [...allFiles].sort()) {
      const actualCount = actualMap[file] ?? 0;
      const budgetCount = ratchetMap[file] ?? 0;
      if (actualCount > budgetCount) {
        errors.push(
          `[knip:${category}] ${file}: ${actualCount} > ${budgetCount} (new dead code exceeds ratchet).`,
        );
      } else if (actualCount < budgetCount) {
        errors.push(
          `[knip:${category}] ${file}: ${actualCount} < ${budgetCount} (debt decreased; run \`npm run check:knip:update\` to tighten baseline).`,
        );
      }
    }
  }

  return {
    errors,
    summary: formatSnapshotSummary(actual),
  };
}

async function executeKnipJson(repoRoot: string, signal?: AbortSignal): Promise<string> {
  const knipEntry = join(repoRoot, 'node_modules', 'knip', 'bin', 'knip.js');
  const args = [
    knipEntry,
    '--config',
    join(repoRoot, 'knip.json'),
    '--reporter',
    'json',
    '--include',
    'files,exports,types,duplicates',
  ];

  try {
    const { stdout } = await execFileAsync(process.execPath, args, {
      cwd: repoRoot,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
      signal,
    });
    return stdout;
  } catch (error) {
    return extractKnipExecStdout(error);
  }
}

export async function runKnipCheck(
  repoRoot: string = defaultRepoRoot,
  options?: RunKnipCheckOptions,
): Promise<KnipEvaluation> {
  const runner = options?.executeKnip ?? executeKnipJson;
  const rawJson = await runner(repoRoot, options?.signal);
  const actual = parseKnipJsonReport(rawJson);
  const ratchetPath = join(repoRoot, KNIP_RATCHET_REL);

  if (options?.updateRatchet) {
    let deltaSummary = formatSnapshotSummary(actual);
    if (existsSync(ratchetPath)) {
      const prevRaw = await readFile(ratchetPath, 'utf8');
      const previous = parseKnipRatchet(prevRaw);
      const diff = diffKnipRatchets(previous, actual);
      deltaSummary = diff.summary;
      if (diff.increases.length > 0 && !options.allowIncrease) {
        return {
          errors: [
            ...diff.increases,
            `Refusing to increase ${KNIP_RATCHET_REL} (${diff.increases.length} increase(s)). Fix the new dead code or pass --allow-increase if an un-wired asset is intentionally retained.`,
          ],
          summary: deltaSummary,
        };
      }
    }
    await writeFile(ratchetPath, `${JSON.stringify(actual, null, 2)}\n`, 'utf8');
    return {
      errors: [],
      summary: `Updated ${KNIP_RATCHET_REL} (${deltaSummary})`,
    };
  }

  let rawRatchet: string;
  try {
    rawRatchet = await readFile(ratchetPath, 'utf8');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read ${KNIP_RATCHET_REL}: ${message}`);
  }
  const ratchet = parseKnipRatchet(rawRatchet);
  return evaluateKnipRatchet(actual, ratchet);
}

export function runKnipSelfTest(): void {
  const parsed = parseKnipJsonReport(
    JSON.stringify({
      issues: [
        {
          file: 'server\\dead.ts',
          files: [{ name: 'server/dead.ts' }],
          exports: [{ name: 'unusedFn' }],
          types: [{ name: 'UnusedType' }],
          duplicates: [],
        },
      ],
    }),
  );
  assert.deepEqual(parsed.unusedFiles, ['server/dead.ts']);
  assert.deepEqual(parsed.unusedExports, { 'server/dead.ts': 1 });
  assert.deepEqual(parsed.unusedTypes, { 'server/dead.ts': 1 });

  const exact = evaluateKnipRatchet(parsed, parsed);
  assert.deepEqual(exact.errors, []);

  const regression = evaluateKnipRatchet(
    {
      unusedFiles: ['server/dead.ts', 'server/new-dead.ts'],
      unusedExports: { 'server/dead.ts': 2 },
      unusedTypes: { 'server/dead.ts': 1 },
      duplicates: {},
    },
    parsed,
  );
  assert.equal(regression.errors.length, 2);

  const tightened = evaluateKnipRatchet(
    { unusedFiles: [], unusedExports: {}, unusedTypes: { 'server/dead.ts': 1 }, duplicates: {} },
    parsed,
  );
  assert.equal(tightened.errors.length, 2);

  const diff = diffKnipRatchets(parsed, {
    unusedFiles: [],
    unusedExports: { 'server/dead.ts': 2 },
    unusedTypes: { 'server/dead.ts': 1 },
    duplicates: {},
  });
  assert.equal(diff.increases.length, 1);
  assert.equal(diff.decreases.length, 1);

  assert.throws(() => parseKnipJsonReport('{bad-json'), /Invalid knip JSON/i);
  assert.throws(
    () => extractKnipExecStdout({ code: 2, stdout: '{"issues":[]}', stderr: 'config error' }),
    /Failed to execute knip/i,
  );
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) {
    runKnipSelfTest();
    console.log('[check:knip] self-test passed.');
  } else {
    const controller = new AbortController();
    const onSignal = (sig: NodeJS.Signals) => {
      controller.abort();
      process.exitCode = sig === 'SIGINT' ? 130 : 143;
    };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
    try {
      const updateRatchet = argv.includes('--update-ratchet');
      const allowIncrease = argv.includes('--allow-increase');
      const result = await runKnipCheck(defaultRepoRoot, {
        updateRatchet,
        allowIncrease,
        signal: controller.signal,
      });
      if (result.errors.length === 0) {
        console.log(`[check:knip] ok — ${result.summary}`);
      } else {
        console.error(`[check:knip] FAILED (${result.errors.length} issue(s)):`);
        for (const err of result.errors) {
          console.error(`  ${err}`);
        }
        process.exitCode = 1;
      }
    } finally {
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
    }
  }
}
