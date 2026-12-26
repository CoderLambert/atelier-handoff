/**
 * @file 跨平台执行前端 Node 单元测试。
 * @implementation 递归扫描 frontend/src 下所有 .test.{ts,mts,tsx} 文件（排除 *.browser.test.{ts,mts,tsx} 分层文件），识别 .ts/.mts/.tsx 显式路径参数，注入 TSX_TSCONFIG_PATH、CSS 空钩子与前端测试运行时钩子（esbuild 默认 CSS/Monaco 别名及 Chromium 确定性渲染参数），默认限制并发，兼容 Windows cmd/PowerShell、macOS 与 Linux。
 * @updated 2026-12-25T20:36:00-08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const defaultPatterns = ['frontend/src/**/*.test.{ts,mts,tsx}'];
const BROWSER_ONLY_TEST_RE = /\.browser\.test\.(?:ts|mts|tsx)$/;

const extraArgs = process.argv.slice(2);
const hasExplicitTargets = extraArgs.some(
  (arg) =>
    !arg.startsWith('-') &&
    (arg.endsWith('.ts') ||
      arg.endsWith('.mts') ||
      arg.endsWith('.tsx') ||
      existsSync(resolve(root, arg))),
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
    '--import',
    './scripts/test-runtime-hook.mts',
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
