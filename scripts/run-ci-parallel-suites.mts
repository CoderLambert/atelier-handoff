/**
 * @file 并发执行 CI 中的 Electron 终端冒烟、前端、插件与后端测试套件。
 * @implementation 在自托管多核 runner 上将原本串行的 4 个独立验证套件（terminal-smoke、frontend、plugins、backend）并行拉起，共享持久化 NODE_COMPILE_CACHE，为短套件缓冲输出以避免日志交错，结束后按套件打印耗时汇总并在任一套件失败时输出完整错误日志与非零退出码。
 * @updated 2027-01-02T02:50:00-08:00
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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
}

const root = fileURLToPath(new URL('..', import.meta.url));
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

const suites: readonly SuiteSpec[] = [
  {
    name: 'terminal-smoke',
    command: 'xvfb-run',
    args: ['-a', process.execPath, '--import', 'tsx', 'scripts/smoke/terminal.mts'],
  },
  {
    name: 'frontend',
    command: process.execPath,
    args: ['--import', 'tsx', 'scripts/run-frontend-tests.mts', '--test-concurrency=4'],
  },
  {
    name: 'plugins',
    command: 'npm',
    args: ['run', 'test:plugins'],
  },
  {
    name: 'backend',
    command: process.execPath,
    args: ['--import', 'tsx', 'scripts/run-backend-tests.mts'],
    streamOutput: true,
  },
];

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
console.log(
  `[ci-parallel] Starting ${suites.length} suites concurrently: ${suites.map((s) => s.name).join(', ')}`,
);

const results = await Promise.all(suites.map((suite) => runSuite(suite)));
const totalWallSec = ((performance.now() - wallStart) / 1000).toFixed(2);

for (const result of results) {
  if (result.exitCode !== 0 && result.output.trim().length > 0) {
    console.error(`\n===== [${result.name}] FAILURE LOG START =====`);
    console.error(result.output);
    console.error(`===== [${result.name}] FAILURE LOG END =====\n`);
  }
}

console.log('\n[ci-parallel] Summary:');
for (const result of results) {
  const status = result.exitCode === 0 ? 'PASS' : 'FAIL';
  console.log(
    `  ${result.name.padEnd(16)} : ${(result.durationMs / 1000).toFixed(2).padStart(6)}s [${status}]`,
  );
}
console.log(`  ${'TOTAL wall time'.padEnd(16)} : ${totalWallSec.padStart(6)}s`);

const failed = results.filter((result) => result.exitCode !== 0);
if (failed.length > 0) {
  console.error(`[ci-parallel] Failed suites: ${failed.map((f) => f.name).join(', ')}`);
  process.exitCode = 1;
}
