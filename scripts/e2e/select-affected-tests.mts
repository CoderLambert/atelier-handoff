/**
 * @file 受影响 E2E 测试筛选与执行统一 CLI 入口。
 * @implementation 支持 --base/--ci/--json 输出结构化决策，以及 --run component|web|desktop 一站式安全执行（0 命中直接跳过、子集使用锚定正则路径避免跨目录误匹配、透传额外 Playwright 参数）。
 * @updated 2026-12-31T03:15:00+08:00
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildFrontendDependencyGraph,
  discoverAvailableTests,
} from './affected-selector/dep-graph.mjs';
import { collectChangedFiles } from './affected-selector/git-diff.mjs';
import {
  escapePlaywrightPathFilter,
  planAffectedE2E,
  type AffectedPlan,
  type SuitePlan,
} from './affected-selector/planner.mjs';

type RunTarget = 'component' | 'web' | 'desktop';

interface ParsedCliArgs {
  readonly baseRef: string;
  readonly ci: boolean;
  readonly json: boolean;
  readonly runTarget: RunTarget | null;
  readonly passthroughArgs: readonly string[];
}

const SCRIPT_DIR = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  let baseRef = 'origin/main';
  let ci = false;
  let json = false;
  let runTarget: RunTarget | null = null;
  const passthroughArgs: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      passthroughArgs.push(...argv.slice(i + 1));
      break;
    }
    if (arg === '--ci') {
      ci = true;
      continue;
    }
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg === '--base') {
      const value = argv[i + 1];
      if (!value) {
        throw new Error('--base requires a git ref argument');
      }
      baseRef = value;
      i += 1;
      continue;
    }
    if (arg === '--run') {
      const value = argv[i + 1];
      if (value !== 'component' && value !== 'web' && value !== 'desktop') {
        throw new Error('--run requires one of: component, web, desktop');
      }
      runTarget = value;
      i += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  return { baseRef, ci, json, runTarget, passthroughArgs };
}

function selectSuitePlan(plan: AffectedPlan, target: RunTarget): SuitePlan {
  if (target === 'component') {
    return plan.l2;
  }
  if (target === 'web') {
    return plan.l3;
  }
  return plan.l4;
}

async function runPlaywright(args: readonly string[]): Promise<number> {
  const playwrightCli = path.join(REPO_ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
  return new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, [playwrightCli, 'test', ...args], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      windowsHide: true,
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (signal) {
        resolve(1);
        return;
      }
      resolve(code ?? 1);
    });
  });
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const [gitResult, availableTests, depGraph] = await Promise.all([
    collectChangedFiles({ repoRoot: REPO_ROOT, baseRef: args.baseRef, ci: args.ci }),
    discoverAvailableTests(REPO_ROOT),
    buildFrontendDependencyGraph(REPO_ROOT),
  ]);

  const plan = planAffectedE2E({
    base: args.baseRef,
    changedFiles: gitResult.changedFiles,
    availableTests,
    depGraph,
    degradedToAll: gitResult.degradedToAll,
    degradeReason: gitResult.reason,
  });

  if (args.json || !args.runTarget) {
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    return;
  }

  const suite = selectSuitePlan(plan, args.runTarget);
  if (suite.mode === 'none') {
    process.stdout.write(
      `[affected-e2e] Skipping ${args.runTarget} suite (${plan.changedFilesCount} changed files): ${suite.reasons.join('; ')}\n`,
    );
    return;
  }

  const playwrightArgs: string[] = [
    '--config',
    'tests/e2e/playwright.config.ts',
    `--project=${args.runTarget}`,
    ...args.passthroughArgs,
  ];

  if (suite.mode === 'subset' || args.runTarget === 'desktop') {
    const label = suite.mode === 'subset' ? 'affected' : 'registered';
    process.stdout.write(
      `[affected-e2e] Running ${suite.files.length} ${label} ${args.runTarget} test(s): ${suite.reasons.join('; ')}\n`,
    );
    for (const file of suite.files) {
      playwrightArgs.push(escapePlaywrightPathFilter(file));
    }
  } else {
    process.stdout.write(
      `[affected-e2e] Running full ${args.runTarget} suite (${suite.files.length} test(s)): ${suite.reasons.join('; ')}\n`,
    );
  }

  const exitCode = await runPlaywright(playwrightArgs);
  process.exitCode = exitCode;
}

await main();
