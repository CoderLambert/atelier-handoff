/**
 * @file 跨平台执行后端与共享契约 Node 单元测试。
 * @implementation 使用 node:fs/promises glob 递归发现 tests/server/shared/desktop 下所有后端 .test.{ts,mts} 文件（排除由前端测试入口运行的前端别名用例），默认在 POSIX 下为测试进程注入临时隔离 HOME（预置空 .zshrc 避免 zsh 首次配置向导阻塞 PTY）并清除 BASH_ENV/ENV 防止宿主 shell 配置污染，支持显式路径参数透传与默认并发限制。
 * @updated 2027-01-02T02:58:00-08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
const HEAVY_TEST_PRIORITY: readonly string[] = [
  'tests/sessions/conversation-transcript-sdk.test.ts',
  'tests/git-branch/desktop-git-rebuild.test.ts',
  'tests/desktop-channels/channel-session-routing.test.ts',
  'tests/git-branch/branch-orchestration-service.test.ts',
  'tests/agent/native-bash-control-sdk.test.ts',
  'tests/sessions/session-command-routes.test.ts',
  'tests/agent/skill-inheritance-sdk.test.ts',
  'tests/agent/plan-proposal-sdk.test.ts',
  'tests/git-branch/git-commit-plan-recovery.test.ts',
  'tests/sessions/session-forks.test.ts',
  'tests/git-branch/git-multi-commit-api.test.ts',
  'tests/git-branch/git-workbench.test.ts',
  'tests/agent/native-subagent-insertion-sdk.test.ts',
  'tests/terminal/terminal-manager.test.ts',
  'tests/workbench-infra/app/execution-policy.test.ts',
  'tests/workbench-infra/app/permissions-files-commands.test.ts',
  'tests/agent/agent-profiles.test.ts',
  'tests/providers-gateway/codex-model-catalog.test.ts',
];
const HEAVY_PRIORITY_INDEX = new Map(HEAVY_TEST_PRIORITY.map((file, idx) => [file, idx]));

function compareByLptOrder(a: string, b: string): number {
  const rankA = HEAVY_PRIORITY_INDEX.get(a);
  const rankB = HEAVY_PRIORITY_INDEX.get(b);
  if (rankA !== undefined || rankB !== undefined) {
    return (rankA ?? Number.MAX_SAFE_INTEGER) - (rankB ?? Number.MAX_SAFE_INTEGER);
  }
  const sdkA = a.endsWith('-sdk.test.ts') ? 0 : 1;
  const sdkB = b.endsWith('-sdk.test.ts') ? 0 : 1;
  if (sdkA !== sdkB) return sdkA - sdkB;
  return a.localeCompare(b);
}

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
    ).sort(compareByLptOrder);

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
    : Math.max(4, Math.min(availableParallelism() - 4, 14));

const shouldIsolatePosixHome =
  process.platform !== 'win32' && process.env.ATELIER_TEST_KEEP_HOST_HOME !== '1';
const isolatedHome = shouldIsolatePosixHome
  ? mkdtempSync(join(tmpdir(), 'atelier-backend-test-home-'))
  : undefined;

const compileCacheDir =
  process.env.NODE_COMPILE_CACHE ||
  (process.env.ATELIER_DISABLE_COMPILE_CACHE === '1'
    ? ''
    : join(root, '.cache', 'node-compile-cache'));
if (compileCacheDir) {
  mkdirSync(compileCacheDir, { recursive: true });
}

const childEnv: NodeJS.ProcessEnv = {
  ...process.env,
  ...(compileCacheDir ? { NODE_COMPILE_CACHE: compileCacheDir } : {}),
  ...(process.env.ATELIER_TEST_FAST_SQLITE === undefined ? { ATELIER_TEST_FAST_SQLITE: '1' } : {}),
};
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
