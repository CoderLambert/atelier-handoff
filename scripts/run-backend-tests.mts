/**
 * @file 跨平台执行后端与共享契约 Node 单元测试。
 * @implementation 使用 node:fs/promises glob 递归发现 tests/server/shared/desktop 下所有 .test.{ts,mts} 文件，支持显式路径参数透传与默认并发限制，解除 package.json 单层 tests/*.test.ts 硬编码限制。
 * @updated 2026-12-27T03:25:00-06:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const defaultPatterns = [
  'tests/**/*.test.{ts,mts}',
  'server/**/*.test.{ts,mts}',
  'shared/**/*.test.{ts,mts}',
  'desktop/**/*.test.{ts,mts}',
];

const extraArgs = process.argv.slice(2);
const hasExplicitTargets = extraArgs.some(
  (arg) =>
    !arg.startsWith('-') &&
    (arg.endsWith('.ts') || arg.endsWith('.mts') || existsSync(resolve(root, arg))),
);

const matchedFiles = hasExplicitTargets
  ? []
  : Array.from(
      new Set(
        (
          await Promise.all(
            defaultPatterns.map(async (pattern) => {
              const matched: string[] = [];
              for await (const entry of glob(pattern, { cwd: root })) {
                matched.push(entry.replaceAll('\\', '/'));
              }
              return matched;
            }),
          )
        ).flat(),
      ),
    ).sort();

if (!hasExplicitTargets && matchedFiles.length === 0) {
  throw new Error('No backend test files matched.');
}

const hasExplicitConcurrency = extraArgs.some(
  (arg) => arg === '--test-concurrency' || arg.startsWith('--test-concurrency='),
);

const result = spawnSync(
  process.execPath,
  [
    '--import',
    'tsx',
    '--test',
    ...(hasExplicitConcurrency ? [] : ['--test-concurrency=4']),
    ...extraArgs,
    ...matchedFiles,
  ],
  {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  },
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
