/**
 * @file 跨平台执行后端与共享契约 Node 单元测试。
 * @implementation 使用 node:fs/promises glob 递归发现 tests/server/shared/desktop 下所有 .test.{ts,mts} 文件，默认在 POSIX 下为测试进程注入临时隔离 HOME 并清除 BASH_ENV/ENV 防止宿主 shell 配置污染，支持显式路径参数透传与默认并发限制。
 * @updated 2026-12-29T04:35:00-08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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

const shouldIsolatePosixHome =
  process.platform !== 'win32' && process.env.ATELIER_TEST_KEEP_HOST_HOME !== '1';
const isolatedHome = shouldIsolatePosixHome
  ? mkdtempSync(join(tmpdir(), 'atelier-backend-test-home-'))
  : undefined;

const childEnv: NodeJS.ProcessEnv = { ...process.env };
delete childEnv.BASH_ENV;
delete childEnv.ENV;
if (isolatedHome) {
  childEnv.HOME = isolatedHome;
}

try {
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
      env: childEnv,
    },
  );

  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (isolatedHome) {
    rmSync(isolatedHome, { recursive: true, force: true });
  }
}
