/**
 * @file 并行编排全量 npm run check 验收门禁（含原生 oxfmt、oxlint、type-aware 异步 Lint、Knip 死代码棘轮、配置指纹缓存守卫与双信号量调度）。
 * @implementation 先内联执行 ensureMarkdownBuild 与 .cache/check-manifest.json 配置指纹失效校验，再按硬件自适应双信号量调度共享 AST 静态检查、Knip 死代码零噪声棘轮、oxlint --type-aware（server/shared/desktop）、全仓 oxfmt --check、oxlint、5 路原生增量 tsc、插件 bundle 校验与内置 ast-grep 扫描；直接解析 JS 入口与原生二进制绕过跨平台 .cmd 垫片，处理 SIGINT/SIGTERM 清理全部在途子进程，并在缓存启用时开启 NODE_COMPILE_CACHE。
 * @updated 2026-12-30T14:36:00+08:00
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { availableParallelism, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { prepareCheckCaches } from './check-runner/cache-guard.mjs';
import {
  computeConcurrencyProfile,
  runScheduledTasks,
  type ScheduledTask,
  type TaskRunOutput,
} from './check-runner/scheduler.mjs';
import { runAstRulesCheck } from './checks/ast-rules.mjs';
import { ensureMarkdownBuild } from './ensure-markdown-build.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FORMAT_GLOBS: readonly string[] = [
  '{desktop,server,shared,scripts,tests}/**/*.{ts,tsx,mts,cts,js,mjs}',
  'packages/markdown/scripts/*.mts',
  'package.json',
  'tsconfig*.json',
  'knip.json',
  '.oxfmtrc.json',
  '.oxlintrc.json',
  '.oxlintrc.type-aware.json',
  'frontend/**/*.{tsx,ts,css,html,json}',
  'examples/plugins/*/src/**/*.{ts,tsx,css}',
];

export const DEFAULT_RUN_CHECK_TASK_IDS: readonly string[] = [
  'checks:static',
  'check:knip',
  'lint:type-aware',
  'tsc:frontend',
  'tsc:root',
  'lint:oxlint',
  'plugins:bundle',
  'tsc:tools',
  'tsc:desktop',
  'tsc:plugins',
  'ast-rules',
  'format:check',
];

interface SpawnCommandSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
}

const SIGKILL_GRACE_MS = 2_000;

function runCommandAsync(spec: SpawnCommandSpec, signal: AbortSignal): Promise<TaskRunOutput> {
  if (signal.aborted) {
    return Promise.resolve({
      ok: false,
      aborted: true,
      exitCode: 130,
      stdout: '',
      stderr: 'aborted',
    });
  }
  return new Promise<TaskRunOutput>((resolveResult) => {
    const child = spawn(spec.command, spec.args, {
      cwd: REPO_ROOT,
      env: spec.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let closed = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    child.stdout?.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr?.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

    const clearTimersAndListeners = () => {
      closed = true;
      signal.removeEventListener('abort', onAbort);
      if (killTimer !== undefined) {
        clearTimeout(killTimer);
        killTimer = undefined;
      }
    };

    const onAbort = () => {
      if (!closed) {
        child.kill();
        killTimer = setTimeout(() => {
          if (!closed) {
            child.kill('SIGKILL');
          }
        }, SIGKILL_GRACE_MS);
        killTimer.unref();
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });

    child.on('error', (error) => {
      clearTimersAndListeners();
      resolveResult({
        ok: false,
        aborted: signal.aborted,
        exitCode: 1,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: `${Buffer.concat(stderrChunks).toString('utf8')}\n${error.message}`.trim(),
      });
    });

    child.on('close', (code, termSignal) => {
      clearTimersAndListeners();
      const exitCode = code ?? (termSignal ? 130 : 1);
      resolveResult({
        ok: exitCode === 0 && !signal.aborted,
        aborted: signal.aborted,
        exitCode,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });
  });
}

function resolveNativeTscCommand(): { command: string; prefixArgs: readonly string[] } {
  const pkg = `@typescript/typescript-${process.platform}-${process.arch}`;
  const binName = process.platform === 'win32' ? 'tsc.exe' : 'tsc';
  const nativeExe = join(REPO_ROOT, 'node_modules', pkg, 'lib', binName);
  if (existsSync(nativeExe)) {
    return { command: nativeExe, prefixArgs: [] };
  }
  return {
    command: process.execPath,
    prefixArgs: [join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc')],
  };
}

function parseCliFlags(argv: readonly string[]): {
  noCache: boolean;
  failFast: boolean;
  overrideJobs?: number;
} {
  const noCache =
    argv.includes('--no-cache') ||
    process.env.ATELIER_CHECK_NO_CACHE === '1' ||
    process.env.ATELIER_CHECK_NO_CACHE === 'true';
  const failFast = argv.includes('--fail-fast');

  let rawJobs: string | undefined;
  const jobsEqFlag = argv.find((arg) => arg.startsWith('--jobs='));
  if (jobsEqFlag !== undefined) {
    rawJobs = jobsEqFlag.slice('--jobs='.length);
  } else {
    const jobsIdx = argv.indexOf('--jobs');
    if (jobsIdx >= 0) {
      rawJobs = argv[jobsIdx + 1] ?? '';
    } else {
      rawJobs = process.env.ATELIER_CHECK_JOBS;
    }
  }

  let overrideJobs: number | undefined;
  if (rawJobs !== undefined && rawJobs.trim() !== '') {
    const parsedJobs = Number(rawJobs);
    if (Number.isInteger(parsedJobs) && parsedJobs > 0) {
      overrideJobs = parsedJobs;
    } else {
      console.warn(
        `[check] Ignoring invalid --jobs / ATELIER_CHECK_JOBS value "${rawJobs}"; using auto profile.`,
      );
    }
  }

  return { noCache, failFast, overrideJobs };
}

async function main(): Promise<void> {
  const totalStart = performance.now();
  const flags = parseCliFlags(process.argv.slice(2));
  const cpus = availableParallelism();
  const profile = computeConcurrencyProfile({
    cpus,
    totalMemoryBytes: totalmem(),
    overrideJobs: flags.overrideJobs,
  });

  // Phase 1: Ensure @atelier/markdown dist artifacts are fresh before typechecking/linting.
  const mdStart = performance.now();
  await ensureMarkdownBuild();
  const mdDurationMs = performance.now() - mdStart;

  // Phase 2: Config-fingerprint cache guard (purges stale domains before any tool reads cache).
  const cacheResult = await prepareCheckCaches(REPO_ROOT, { noCache: flags.noCache });
  const { paths } = cacheResult;
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  if (flags.noCache) {
    delete childEnv.NODE_COMPILE_CACHE;
  } else {
    childEnv.NODE_COMPILE_CACHE = paths.compileCacheDir;
  }

  console.log(
    `[check] concurrency: global=${profile.globalSlots}, tsc=${profile.tscSlots} ` +
      `(cpus=${cpus}, cache=${flags.noCache ? 'disabled' : 'enabled'}, format=oxfmt:full` +
      `${cacheResult.invalidatedDomains.length > 0 ? `, invalidated=${cacheResult.invalidatedDomains.join(',')}` : ''})`,
  );

  const tscBin = resolveNativeTscCommand();
  const oxfmtEntry = join(REPO_ROOT, 'node_modules', 'oxfmt', 'bin', 'oxfmt');
  const oxlintEntry = join(REPO_ROOT, 'node_modules', 'oxlint', 'bin', 'oxlint');
  const oxlintThreads = String(Math.max(2, Math.min(4, cpus)));

  const makeTscTask = (
    id: string,
    projectArgs: readonly string[],
    buildInfoFile: string,
  ): ScheduledTask => {
    const cacheArgs = flags.noCache ? [] : ['--incremental', '--tsBuildInfoFile', buildInfoFile];
    return {
      id,
      lane: 'tsc',
      run: (signal) =>
        runCommandAsync(
          {
            command: tscBin.command,
            args: [...tscBin.prefixArgs, ...projectArgs, '--noEmit', ...cacheArgs],
            env: childEnv,
          },
          signal,
        ),
    };
  };

  const formatTask: ScheduledTask = {
    id: 'format:check',
    lane: 'node',
    run: (signal) =>
      runCommandAsync(
        {
          command: process.execPath,
          args: [oxfmtEntry, '--check', ...FORMAT_GLOBS],
          env: childEnv,
        },
        signal,
      ),
  };

  const oxlintTask: ScheduledTask = {
    id: 'lint:oxlint',
    lane: 'node',
    run: (signal) =>
      runCommandAsync(
        {
          command: process.execPath,
          args: [
            oxlintEntry,
            '--threads',
            oxlintThreads,
            'server',
            'shared',
            'desktop',
            'frontend/src',
            'examples/plugins',
            'packages/markdown/src',
            'packages/markdown/scripts',
            'scripts',
            'tests',
          ],
          env: childEnv,
        },
        signal,
      ),
  };

  const oxlintTypeAwareTask: ScheduledTask = {
    id: 'lint:type-aware',
    lane: 'tsc',
    run: (signal) =>
      runCommandAsync(
        {
          command: process.execPath,
          args: [
            oxlintEntry,
            '--type-aware',
            '-c',
            '.oxlintrc.type-aware.json',
            '--threads',
            oxlintThreads,
            'server',
            'shared',
            'desktop',
            'frontend/src',
            'examples/plugins',
          ],
          env: childEnv,
        },
        signal,
      ),
  };

  const knipTask: ScheduledTask = {
    id: 'check:knip',
    lane: 'node',
    run: (signal) =>
      runCommandAsync(
        {
          command: process.execPath,
          args: ['--import', 'tsx', join(REPO_ROOT, 'scripts/checks/knip.mts')],
          env: childEnv,
        },
        signal,
      ),
  };

  const astRulesTask: ScheduledTask = {
    id: 'ast-rules',
    lane: 'node',
    run: (signal) =>
      runAstRulesCheck({
        repoRoot: REPO_ROOT,
        env: childEnv,
        signal,
      }),
  };

  const staticChecksTask: ScheduledTask = {
    id: 'checks:static',
    lane: 'node',
    run: (signal) =>
      runCommandAsync(
        {
          command: process.execPath,
          args: ['--import', 'tsx', join(REPO_ROOT, 'scripts/checks/run-all.mts')],
          env: childEnv,
        },
        signal,
      ),
  };

  // LPT (Longest Processing Time first) ordering: start checks:static, check:knip, lint:type-aware and heaviest tsc immediately; oxfmt finishes in <1s.
  const tasks: readonly ScheduledTask[] = [
    staticChecksTask,
    knipTask,
    oxlintTypeAwareTask,
    makeTscTask('tsc:frontend', ['-p', 'frontend/tsconfig.json'], paths.tscBuildInfo.frontend),
    makeTscTask('tsc:root', [], paths.tscBuildInfo.root),
    oxlintTask,
    {
      id: 'plugins:bundle',
      lane: 'node',
      run: (signal) =>
        runCommandAsync(
          {
            command: process.execPath,
            args: ['--import', 'tsx', join(REPO_ROOT, 'scripts/build-plugins.mts'), '--check'],
            env: childEnv,
          },
          signal,
        ),
    },
    makeTscTask('tsc:tools', ['-p', 'tsconfig.tools.json'], paths.tscBuildInfo.tools),
    makeTscTask('tsc:desktop', ['-p', 'tsconfig.desktop.json'], paths.tscBuildInfo.desktop),
    makeTscTask(
      'tsc:plugins',
      ['-p', 'examples/plugins/tsconfig.json'],
      paths.tscBuildInfo.plugins,
    ),
    astRulesTask,
    formatTask,
  ];

  const actualTaskIds = tasks.map((task) => task.id);
  if (
    actualTaskIds.length !== DEFAULT_RUN_CHECK_TASK_IDS.length ||
    actualTaskIds.some((id, index) => id !== DEFAULT_RUN_CHECK_TASK_IDS[index])
  ) {
    throw new Error(
      `DEFAULT_RUN_CHECK_TASK_IDS mismatch: expected [${DEFAULT_RUN_CHECK_TASK_IDS.join(', ')}], got [${actualTaskIds.join(', ')}]`,
    );
  }

  const shutdownController = new AbortController();
  let interruptedExitCode: number | undefined;
  const handleSignal = (sig: NodeJS.Signals) => {
    if (interruptedExitCode !== undefined) return;
    interruptedExitCode = sig === 'SIGINT' ? 130 : 143;
    console.error(`\n[check] Received ${sig}; cancelling in-flight checks...`);
    shutdownController.abort();
  };
  process.on('SIGINT', handleSignal);
  process.on('SIGTERM', handleSignal);

  const results = await runScheduledTasks(tasks, profile, {
    failFast: flags.failFast,
    signal: shutdownController.signal,
    onTaskFinish: (res) => {
      const status = res.ok ? 'PASS' : res.aborted ? 'ABORTED' : 'FAIL';
      console.log(`[check] ${status} ${res.id} (${(res.durationMs / 1000).toFixed(2)}s)`);
    },
  });

  process.off('SIGINT', handleSignal);
  process.off('SIGTERM', handleSignal);

  const failed = results.filter((r) => !r.ok && !r.aborted);
  const aborted = results.filter((r) => r.aborted);
  const totalSec = ((performance.now() - totalStart) / 1000).toFixed(2);

  console.log('\n[check] Summary:');
  console.log(`  ensure-markdown-build : ${(mdDurationMs / 1000).toFixed(2)}s`);
  for (const item of [...results].sort((a, b) => b.durationMs - a.durationMs)) {
    const tag = item.ok ? 'PASS' : item.aborted ? 'ABORTED' : 'FAIL';
    console.log(`  ${item.id.padEnd(21)} : ${(item.durationMs / 1000).toFixed(2)}s [${tag}]`);
  }
  console.log(
    `  TOTAL wall time       : ${totalSec}s (${results.length - failed.length - aborted.length}/${results.length} passed${aborted.length > 0 ? `, ${aborted.length} aborted` : ''})`,
  );

  if (failed.length > 0) {
    console.error('\n[check] Failed task details:');
    for (const item of failed) {
      console.error(`\n--- ${item.id} (exit=${item.exitCode}) ---`);
      if (item.stdout.trim()) console.error(item.stdout.trim());
      if (item.stderr.trim()) console.error(item.stderr.trim());
    }
    process.exitCode = interruptedExitCode ?? 1;
  } else if (interruptedExitCode !== undefined) {
    process.exitCode = interruptedExitCode;
  }
}

if (import.meta.main) {
  await main();
}
