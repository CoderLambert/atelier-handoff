/**
 * @file 跨平台执行前端 Node 单元测试。
 * @implementation 递归扫描 frontend/src 下所有 .test.{ts,mts,tsx} 文件（排除 *.browser.test.{ts,mts,tsx} 分层文件），支持精确路径与模块名/目录子串过滤（0 匹配时快速失败，绝不静默回退全量），注入 TSX_TSCONFIG_PATH、CSS 空钩子与前端测试运行时钩子。
 * @updated 2026-12-29T04:35:00-08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const defaultPatterns = ['frontend/src/**/*.test.{ts,mts,tsx}'];
const BROWSER_ONLY_TEST_RE = /\.browser\.test\.(?:ts|mts|tsx)$/;
const FLAGS_WITH_VALUE = new Set([
  '--test-name-pattern',
  '--test-concurrency',
  '--test-reporter',
  '--test-reporter-destination',
  '--test-shard',
  '--test-timeout',
]);

const extraArgs = process.argv.slice(2);
const flagArgs: string[] = [];
const explicitTargets: string[] = [];
const filterTokens: string[] = [];

for (let i = 0; i < extraArgs.length; i += 1) {
  const arg = extraArgs[i]!;
  if (arg.startsWith('-')) {
    flagArgs.push(arg);
    if (FLAGS_WITH_VALUE.has(arg) && i + 1 < extraArgs.length) {
      i += 1;
      flagArgs.push(extraArgs[i]!);
    }
    continue;
  }
  const resolvedArg = resolve(root, arg);
  const normalizedArg = arg.replaceAll('\\', '/').replace(/^\.\//, '');
  const isExistingFile = existsSync(resolvedArg) && statSync(resolvedArg).isFile();
  const isFrontendPath =
    existsSync(resolvedArg) &&
    (normalizedArg === 'frontend' || normalizedArg.startsWith('frontend/'));
  if (
    arg.endsWith('.ts') ||
    arg.endsWith('.mts') ||
    arg.endsWith('.tsx') ||
    isExistingFile ||
    isFrontendPath
  ) {
    explicitTargets.push(arg);
  } else {
    filterTokens.push(arg);
  }
}

let matchedFiles: string[] = [];
if (explicitTargets.length === 0 || filterTokens.length > 0) {
  const discovered = Array.from(
    new Set(
      (
        await Promise.all(
          defaultPatterns.map(async (pattern) => {
            const matched: string[] = [];
            for await (const entry of glob(pattern, { cwd: root })) {
              const normalized = entry.replaceAll('\\', '/');
              if (!BROWSER_ONLY_TEST_RE.test(normalized)) {
                matched.push(normalized);
              }
            }
            return matched;
          }),
        )
      ).flat(),
    ),
  ).sort();

  if (filterTokens.length > 0) {
    const lowered = filterTokens.map((token) => token.toLowerCase());
    matchedFiles = discovered.filter((file) => {
      const target = file.toLowerCase();
      return lowered.some((token) => target.includes(token));
    });
    if (matchedFiles.length === 0) {
      console.error(`No frontend test files matched filters: ${filterTokens.join(', ')}`);
      process.exit(1);
    }
  } else {
    matchedFiles = discovered;
  }
}

const targetsToRun = Array.from(new Set([...explicitTargets, ...matchedFiles]));
if (targetsToRun.length === 0) {
  throw new Error('No frontend test files matched.');
}

const hasExplicitConcurrency = flagArgs.some(
  (arg) => arg === '--test-concurrency' || arg.startsWith('--test-concurrency='),
);

const result = spawnSync(
  process.execPath,
  [
    '--import',
    'tsx',
    '--import',
    './scripts/test-css-hook.mts',
    '--import',
    './scripts/test-runtime-hook.mts',
    '--test',
    ...(hasExplicitConcurrency ? [] : ['--test-concurrency=4']),
    ...flagArgs,
    ...targetsToRun,
  ],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      TSX_TSCONFIG_PATH: 'frontend/tsconfig.json',
    },
  },
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
