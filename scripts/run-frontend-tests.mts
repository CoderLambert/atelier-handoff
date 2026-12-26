/**
 * @file 跨平台执行前端 Node 单元测试。
 * @implementation 注入 TSX_TSCONFIG_PATH 与 CSS 空钩子，默认限制并发避免高核机器下 esbuild/Chromium 争抢，兼容 Windows cmd/PowerShell、macOS 与 Linux。
 * @updated 2026-12-25T20:15:00-08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const defaultPatterns = [
  'frontend/src/app/*.test.ts',
  'frontend/src/app/plugins/*/*.test.ts',
  'frontend/src/app/quick-actions/*.test.ts',
  'frontend/src/desktop-rpc/*.test.ts',
  'frontend/src/features/*/*.test.ts',
  'frontend/src/features/*/*/*.test.ts',
  'frontend/src/use-query/*/*.test.ts',
];

const extraArgs = process.argv.slice(2);
const hasExplicitTargets = extraArgs.some(
  (arg) =>
    !arg.startsWith('-') &&
    (arg.endsWith('.ts') || arg.endsWith('.mts') || existsSync(resolve(root, arg))),
);

const matchedFiles = hasExplicitTargets
  ? []
  : (
      await Promise.all(
        defaultPatterns.map(async (pattern) => {
          const matched: string[] = [];
          for await (const entry of glob(pattern, { cwd: root })) {
            matched.push(entry.replaceAll('\\', '/'));
          }
          return matched;
        }),
      )
    )
      .flat()
      .sort();

if (!hasExplicitTargets && matchedFiles.length === 0) {
  throw new Error('No frontend test files matched.');
}

const hasExplicitConcurrency = extraArgs.some(
  (arg) => arg === '--test-concurrency' || arg.startsWith('--test-concurrency='),
);

const result = spawnSync(
  process.execPath,
  [
    '--import',
    'tsx',
    '--import',
    './scripts/test-css-hook.mts',
    '--test',
    ...(hasExplicitConcurrency ? [] : ['--test-concurrency=4']),
    ...extraArgs,
    ...matchedFiles,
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
