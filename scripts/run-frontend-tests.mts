/**
 * @file 跨平台执行前端 Node 单元测试。
 * @implementation 递归扫描 frontend/src 下所有 .test.{ts,mts,tsx} 文件（排除 *.browser.test.{ts,mts,tsx} 分层文件）及使用前端路径别名的集成一致性单测，支持精确路径与模块名/目录子串过滤（0 匹配时快速失败，绝不静默回退全量），并在未显式指定 ATELIER_TEST_CHROMIUM 时自动复用本地 Playwright 缓存的 Chromium 可执行文件，同时注入 TSX_TSCONFIG_PATH、CSS 空钩子与前端测试运行时钩子。
 * @updated 2027-01-02T02:50:00-08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { availableParallelism, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const defaultPatterns = [
  'frontend/src/**/*.test.{ts,mts,tsx}',
  'tests/e2e/session-performance/consistency.test.ts',
];
const BROWSER_ONLY_TEST_RE = /\.browser\.test\.(?:ts|mts|tsx)$/;
const FLAGS_WITH_VALUE = new Set([
  '--test-name-pattern',
  '--test-concurrency',
  '--test-reporter',
  '--test-reporter-destination',
  '--test-shard',
  '--test-timeout',
]);

function resolvePlaywrightBrowsersRoot(): string {
  const configured = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (configured && configured !== '0') {
    return configured;
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Caches', 'ms-playwright');
  }
  if (process.platform === 'win32') {
    return join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'ms-playwright');
  }
  return join(homedir(), '.cache', 'ms-playwright');
}

function resolveDefaultTestChromium(): string | undefined {
  if (process.env.ATELIER_TEST_CHROMIUM) {
    return process.env.ATELIER_TEST_CHROMIUM;
  }
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) {
    return process.env.CHROMIUM_PATH;
  }

  const browsersRoot = resolvePlaywrightBrowsersRoot();
  if (!existsSync(browsersRoot)) {
    return undefined;
  }

  let entries: string[];
  try {
    entries = readdirSync(browsersRoot).sort().reverse();
  } catch {
    return undefined;
  }

  const relativeBinaries =
    process.platform === 'darwin'
      ? [
          ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell'],
          ['chrome-headless-shell-mac-x64', 'chrome-headless-shell'],
          [
            'chrome-mac-arm64',
            'Google Chrome for Testing.app',
            'Contents',
            'MacOS',
            'Google Chrome for Testing',
          ],
          ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'],
        ]
      : process.platform === 'win32'
        ? [
            ['chrome-headless-shell-win64', 'chrome-headless-shell.exe'],
            ['chrome-win', 'chrome.exe'],
          ]
        : [
            ['chrome-headless-shell-linux64', 'chrome-headless-shell'],
            ['chrome-linux', 'headless_shell'],
            ['chrome-linux', 'chrome'],
          ];

  for (const entry of entries) {
    if (!entry.startsWith('chromium_headless_shell-') && !entry.startsWith('chromium-')) {
      continue;
    }
    for (const segments of relativeBinaries) {
      const candidate = join(browsersRoot, entry, ...segments);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

const extraArgs = process.argv.slice(2);
const flagArgs: string[] = [];
const explicitTargets: string[] = [];
const filterTokens: string[] = [];

for (let i = 0; i < extraArgs.length; i += 1) {
  const arg = extraArgs[i];
  if (arg === undefined) {
    continue;
  }
  if (arg.startsWith('-')) {
    flagArgs.push(arg);
    if (FLAGS_WITH_VALUE.has(arg) && i + 1 < extraArgs.length) {
      i += 1;
      const valueArg = extraArgs[i];
      if (valueArg !== undefined) {
        flagArgs.push(valueArg);
      }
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
const envConcurrency = Number(process.env.ATELIER_TEST_CONCURRENCY);
const defaultConcurrency =
  Number.isInteger(envConcurrency) && envConcurrency > 0
    ? envConcurrency
    : Math.max(4, Math.min(availableParallelism() - 2, 12));

const resolvedTestChromium = resolveDefaultTestChromium();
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
  TSX_TSCONFIG_PATH: 'frontend/tsconfig.json',
};
if (resolvedTestChromium && !childEnv.ATELIER_TEST_CHROMIUM) {
  childEnv.ATELIER_TEST_CHROMIUM = resolvedTestChromium;
}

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
    ...(hasExplicitConcurrency ? [] : [`--test-concurrency=${defaultConcurrency}`]),
    ...flagArgs,
    ...targetsToRun,
  ],
  {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
    env: childEnv,
  },
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
