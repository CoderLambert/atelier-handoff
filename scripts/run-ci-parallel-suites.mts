/**
 * @file 并发执行 CI 中的 Electron 终端冒烟、前端、插件与后端测试套件（支持全量与 PR 增量受影响模式）。
 * @implementation 在自托管多核 runner 上将 4 个独立验证套件（terminal-smoke、frontend、plugins、backend）并行拉起，共享持久化 NODE_COMPILE_CACHE；在 --mode=affected 下调用 scripts/affected-unit-tests.mts 按变更域精准裁剪测试集并在高风险/未知路径时保守回退全量，为短套件缓冲输出以避免日志交错，结束后按套件打印耗时汇总并在任一套件失败时输出完整错误日志与非零退出码。
 * @updated 2027-01-02T03:22:00-08:00
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAffectedUnitTestPlan } from './affected-unit-tests.mjs';

interface SuiteSpec {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly streamOutput?: boolean;
}

interface SuiteResult {
  readonly name: string;
  readonly exitCode: number;
  readonly durationMs: number;
  readonly output: string;
  readonly skipped?: boolean;
}

const root = fileURLToPath(new URL('..', import.meta.url));
const cliArgs = process.argv.slice(2);
let mode: 'full' | 'affected' =
  process.env.ATELIER_CI_TEST_MODE === 'affected' ? 'affected' : 'full';
let baseRef = 'origin/main';

for (let i = 0; i < cliArgs.length; i += 1) {
  const arg = cliArgs[i];
  if (arg === '--mode=affected') mode = 'affected';
  else if (arg === '--mode=full') mode = 'full';
  else if (arg === '--mode' && cliArgs[i + 1]) {
    mode = cliArgs[i + 1] === 'affected' ? 'affected' : 'full';
    i += 1;
  } else if (arg?.startsWith('--base=')) {
    baseRef = arg.slice('--base='.length);
  } else if (arg === '--base' && cliArgs[i + 1]) {
    baseRef = cliArgs[i + 1] ?? baseRef;
    i += 1;
  }
}

const compileCacheDir =
  process.env.NODE_COMPILE_CACHE ||
  (process.env.ATELIER_DISABLE_COMPILE_CACHE === '1'
    ? ''
    : join(root, '.cache', 'node-compile-cache'));

if (compileCacheDir) {
  mkdirSync(compileCacheDir, { recursive: true });
}

const sharedEnv: NodeJS.ProcessEnv = {
  ...process.env,
  ...(compileCacheDir ? { NODE_COMPILE_CACHE: compileCacheDir } : {}),
};

const plan = await resolveAffectedUnitTestPlan({
  repoRoot: root,
  baseRef,
  ci: true,
  forceFull: mode === 'full',
  forceFullReason: 'Full CI mode requested.',
});

console.log(
  `[ci-parallel] Mode: ${plan.mode} (base=${baseRef}, changed=${plan.changedFiles.length})`,
);
console.log(
  `[ci-parallel] Plan: terminal-smoke=${plan.terminalSmoke.run ? 'run' : 'skip'} (${plan.terminalSmoke.reason})`,
);
console.log(
  `[ci-parallel] Plan: plugins=${plan.plugins.run ? 'run' : 'skip'} (${plan.plugins.reason})`,
);
console.log(`[ci-parallel] Plan: frontend=${plan.frontend.mode} (${plan.frontend.reason})`);
console.log(`[ci-parallel] Plan: backend=${plan.backend.mode} (${plan.backend.reason})`);

const suites: SuiteSpec[] = [];
const skippedResults: SuiteResult[] = [];

if (plan.terminalSmoke.run) {
  suites.push({
    name: 'terminal-smoke',
    command: 'xvfb-run',
    args: ['-a', process.execPath, '--import', 'tsx', 'scripts/smoke/terminal.mts'],
  });
} else {
  skippedResults.push({
    name: 'terminal-smoke',
    exitCode: 0,
    durationMs: 0,
    output: '',
    skipped: true,
  });
}

if (plan.frontend.mode !== 'skip') {
  suites.push({
    name: 'frontend',
    command: process.execPath,
    args: [
      '--import',
      'tsx',
      'scripts/run-frontend-tests.mts',
      '--test-concurrency=4',
      ...(plan.frontend.mode === 'subset' ? plan.frontend.files : []),
    ],
  });
} else {
  skippedResults.push({ name: 'frontend', exitCode: 0, durationMs: 0, output: '', skipped: true });
}

if (plan.plugins.run) {
  suites.push({
    name: 'plugins',
    command: 'npm',
    args: ['run', 'test:plugins'],
  });
} else {
  skippedResults.push({ name: 'plugins', exitCode: 0, durationMs: 0, output: '', skipped: true });
}

if (plan.backend.mode !== 'skip') {
  suites.push({
    name: 'backend',
    command: process.execPath,
    args: [
      '--import',
      'tsx',
      'scripts/run-backend-tests.mts',
      ...(plan.backend.mode === 'subset' ? plan.backend.files : []),
    ],
    streamOutput: true,
  });
} else {
  skippedResults.push({ name: 'backend', exitCode: 0, durationMs: 0, output: '', skipped: true });
}

function runSuite(spec: SuiteSpec): Promise<SuiteResult> {
  return new Promise((resolvePromise) => {
    const startedAt = performance.now();
    const chunks: string[] = [];
    const child = spawn(spec.command, [...spec.args], {
      cwd: root,
      env: sharedEnv,
      stdio: spec.streamOutput ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    });

    if (!spec.streamOutput) {
      child.stdout?.on('data', (chunk: Buffer) => {
        chunks.push(chunk.toString('utf8'));
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        chunks.push(chunk.toString('utf8'));
      });
    }

    child.on('error', (error) => {
      const durationMs = performance.now() - startedAt;
      const message = error instanceof Error ? error.stack || error.message : String(error);
      console.error(
        `[ci-parallel] FAIL ${spec.name} (${(durationMs / 1000).toFixed(2)}s): ${message}`,
      );
      resolvePromise({
        name: spec.name,
        exitCode: 1,
        durationMs,
        output: chunks.join('') + `\n${message}\n`,
      });
    });

    child.on('close', (code) => {
      const exitCode = code ?? 1;
      const durationMs = performance.now() - startedAt;
      const status = exitCode === 0 ? 'PASS' : 'FAIL';
      console.log(`[ci-parallel] ${status} ${spec.name} (${(durationMs / 1000).toFixed(2)}s)`);
      resolvePromise({
        name: spec.name,
        exitCode,
        durationMs,
        output: chunks.join(''),
      });
    });
  });
}

const wallStart = performance.now();
if (suites.length === 0) {
  console.log('[ci-parallel] All 4 suites skipped based on changed files.');
} else {
  console.log(
    `[ci-parallel] Starting ${suites.length} suite(s) concurrently: ${suites.map((s) => s.name).join(', ')}`,
  );
}

const executedResults = await Promise.all(suites.map((suite) => runSuite(suite)));
const allResults = [...executedResults, ...skippedResults];
const totalWallSec = ((performance.now() - wallStart) / 1000).toFixed(2);

for (const result of executedResults) {
  if (result.exitCode !== 0 && result.output.trim().length > 0) {
    console.error(`\n===== [${result.name}] FAILURE LOG START =====`);
    console.error(result.output);
    console.error(`===== [${result.name}] FAILURE LOG END =====\n`);
  }
}

console.log('\n[ci-parallel] Summary:');
for (const result of allResults) {
  const status = result.skipped ? 'SKIP' : result.exitCode === 0 ? 'PASS' : 'FAIL';
  console.log(
    `  ${result.name.padEnd(16)} : ${(result.durationMs / 1000).toFixed(2).padStart(6)}s [${status}]`,
  );
}
console.log(`  ${'TOTAL wall time'.padEnd(16)} : ${totalWallSec.padStart(6)}s`);

const failed = executedResults.filter((result) => result.exitCode !== 0);
if (failed.length > 0) {
  console.error(`[ci-parallel] Failed suites: ${failed.map((f) => f.name).join(', ')}`);
  process.exitCode = 1;
}
