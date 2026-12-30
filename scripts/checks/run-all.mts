/**
 * @file 单进程聚合执行全部 6 项静态检查自测与全仓静态边界检查。
 * @implementation 复用单一 SourceSnapshot 在进程内共享目录发现、文件读盘与只读 Babel AST 缓存，避免重复读盘与解析，并隔离汇总全部检查域的错误输出（含单文件语法错误与 Knip 棘轮自测）。
 * @updated 2026-12-30T00:05:00-08:00
 */
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { runArchitectureCheck, runArchitectureSelfTest } from './architecture.mjs';
import { runI18nCheck } from './i18n.mjs';
import { runImportBoundariesSelfTest } from './import-boundaries.mjs';
import { runKnipSelfTest } from './knip.mjs';
import { runQueryBoundariesCheck, runQueryBoundariesSelfTest } from './query-boundaries.mjs';
import { createSourceSnapshot } from './shared-snapshot.mjs';
import { runTypeSafetyCheck, runTypeSafetySelfTest } from './type-safety.mjs';
import { runUiCheck, runUiSelfTest } from './ui.mjs';

const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));

export interface CheckSectionResult {
  readonly name: string;
  readonly durationMs: number;
  readonly errors: readonly string[];
  readonly summary: string;
}

async function runSelfTests(): Promise<CheckSectionResult> {
  const startedAt = performance.now();
  const errors: string[] = [];
  const suites: ReadonlyArray<{ name: string; run: () => void | Promise<void> }> = [
    { name: 'architecture:self-test', run: () => runArchitectureSelfTest() },
    { name: 'import-boundaries:self-test', run: () => runImportBoundariesSelfTest() },
    { name: 'query-boundaries:self-test', run: () => runQueryBoundariesSelfTest() },
    { name: 'type-safety:self-test', run: () => runTypeSafetySelfTest() },
    { name: 'ui:self-test', run: () => runUiSelfTest() },
    { name: 'knip:self-test', run: () => runKnipSelfTest() },
  ];

  for (const suite of suites) {
    try {
      await suite.run();
    } catch (error) {
      const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
      errors.push(`[${suite.name}] ${detail}`);
    }
  }

  return {
    name: 'self-tests',
    durationMs: performance.now() - startedAt,
    errors,
    summary: `All ${suites.length} checker self-tests passed.`,
  };
}

export async function runAllStaticChecks(
  repoRoot: string = defaultRepoRoot,
  options?: { skipSelfTests?: boolean },
): Promise<CheckSectionResult[]> {
  const results: CheckSectionResult[] = [];
  if (!options?.skipSelfTests) {
    results.push(await runSelfTests());
  }

  const snapshot = createSourceSnapshot(repoRoot);
  const runners: ReadonlyArray<{
    name: string;
    run: () => Promise<{ errors: string[]; summary: string }>;
  }> = [
    { name: 'architecture', run: () => runArchitectureCheck(repoRoot, snapshot) },
    { name: 'query-boundaries', run: () => runQueryBoundariesCheck(repoRoot, snapshot) },
    { name: 'type-safety', run: () => runTypeSafetyCheck(repoRoot, snapshot) },
    { name: 'i18n', run: () => runI18nCheck(repoRoot, snapshot) },
    { name: 'ui', run: () => runUiCheck(repoRoot, snapshot) },
  ];

  for (const runner of runners) {
    const startedAt = performance.now();
    try {
      const { errors, summary } = await runner.run();
      results.push({
        name: runner.name,
        durationMs: performance.now() - startedAt,
        errors,
        summary,
      });
    } catch (error) {
      const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
      results.push({
        name: runner.name,
        durationMs: performance.now() - startedAt,
        errors: [detail],
        summary: `${runner.name} threw an unexpected exception.`,
      });
    }
  }

  return results;
}

if (import.meta.main) {
  const sections = await runAllStaticChecks(defaultRepoRoot);
  let totalErrors = 0;
  for (const section of sections) {
    const sec = (section.durationMs / 1000).toFixed(2);
    if (section.errors.length === 0) {
      console.log(`[checks:${section.name}] ok (${sec}s) — ${section.summary}`);
    } else {
      totalErrors += section.errors.length;
      console.error(
        `[checks:${section.name}] FAILED (${sec}s, ${section.errors.length} issue(s)):`,
      );
      for (const err of section.errors) {
        console.error(err);
      }
    }
  }
  if (totalErrors > 0) {
    process.exitCode = 1;
  }
}
