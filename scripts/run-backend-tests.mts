/**
 * @file 跨平台执行后端与共享契约 Node 单元测试。
 * @implementation 使用 node:fs/promises glob 递归发现 tests/server/shared/desktop 下所有后端 .test.{ts,mts} 文件（排除由前端测试入口运行的前端别名用例），默认在 POSIX 下为测试进程注入临时隔离 HOME（预置空 .zshrc 避免 zsh 首次配置向导阻塞 PTY）并清除 BASH_ENV/ENV 防止宿主 shell 配置污染，支持显式路径参数透传与默认并发限制。
 * @updated 2027-01-02T01:04:49-08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const defaultPatterns = [
  'tests/**/*.test.{ts,mts}',
  'server/**/*.test.{ts,mts}',
  'shared/**/*.test.{ts,mts}',
  'desktop/**/*.test.{ts,mts}',
];

const frontendAliasTestFiles = new Set(['tests/e2e/session-performance/consistency.test.ts']);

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
                const normalized = entry.replaceAll('\\', '/');
                if (!frontendAliasTestFiles.has(normalized)) {
                  matched.push(normalized);
                }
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
const envConcurrency = Number(process.env.ATELIER_TEST_CONCURRENCY);
const defaultConcurrency =
  Number.isInteger(envConcurrency) && envConcurrency > 0
    ? envConcurrency
    : Math.max(4, Math.min(availableParallelism() - 2, 12));

const shouldIsolatePosixHome =
  process.platform !== 'win32' && process.env.ATELIER_TEST_KEEP_HOST_HOME !== '1';
const isolatedHome = shouldIsolatePosixHome
  ? mkdtempSync(join(tmpdir(), 'atelier-backend-test-home-'))
  : undefined;

const childEnv: NodeJS.ProcessEnv = { ...process.env };
delete childEnv.BASH_ENV;
delete childEnv.ENV;
if (isolatedHome) {
  writeFileSync(join(isolatedHome, '.zshrc'), '# isolated test home\n', 'utf8');
  childEnv.HOME = isolatedHome;
}

try {
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--test',
      ...(hasExplicitConcurrency ? [] : [`--test-concurrency=${defaultConcurrency}`]),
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
