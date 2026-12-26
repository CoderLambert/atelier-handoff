/**
 * @file 跨平台执行前端 Node 单元测试。
 * @implementation 递归扫描 frontend/src 下所有 .test.{ts,mts,tsx} 文件（排除 browser.test 分层文件），识别 .ts/.mts/.tsx 显式路径参数，注入 TSX_TSCONFIG_PATH、CSS 空钩子及面向前端浏览器测试的 esbuild 默认 CSS/Monaco 别名钩子并默认限制并发，兼容 Windows cmd/PowerShell、macOS 与 Linux。
 * @updated 2026-12-25T19:08:00-08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

const defaultBrowserEsbuildAliases = {
  'monaco-vim': resolve(root, 'node_modules/monaco-vim/dist/index.mjs'),
  'monaco-editor/esm/vs/editor/editor.api': resolve(
    root,
    'node_modules/monaco-editor/esm/vs/editor/editor.api.js',
  ),
  'monaco-editor/esm/vs/editor/common/commands/shiftCommand': resolve(
    root,
    'node_modules/monaco-editor/esm/vs/editor/common/commands/shiftCommand.js',
  ),
};

const esbuildShimUrl = pathToFileURL(
  resolve(root, 'scripts/__atelier_frontend_test_esbuild_shim__.mjs'),
).href;
const esbuildHookSource = `
import { registerHooks } from 'node:module';
const SHIM_URL = ${JSON.stringify(esbuildShimUrl)};
const DEFAULT_ALIASES = ${JSON.stringify(defaultBrowserEsbuildAliases)};
const SHIM_MODULE = [
  "import { createRequire } from 'node:module';",
  "const realEsbuild = createRequire(import.meta.url)('esbuild');",
  "const DEFAULT_ALIASES = " + JSON.stringify(DEFAULT_ALIASES) + ";",
  "export function build(options) {",
  "  if (options && typeof options === 'object' && options.platform === 'browser' && options.bundle === true && options.write === false) {",
  "    return realEsbuild.build({",
  "      ...options,",
  "      loader: { '.css': 'empty', ...(options.loader ?? {}) },",
  "      alias: { ...DEFAULT_ALIASES, ...(options.alias ?? {}) },",
  "    });",
  "  }",
  "  return realEsbuild.build(options);",
  "}",
  "export const { context, transform, transformSync, formatMessages, formatMessagesSync, analyzeMetafile, analyzeMetafileSync, buildSync, initialize, stop, version } = realEsbuild;",
  "export default { ...realEsbuild, build };",
].join('\\n');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'esbuild' && context.parentURL !== SHIM_URL) {
      return { url: SHIM_URL, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === SHIM_URL) {
      return { format: 'module', shortCircuit: true, source: SHIM_MODULE };
    }
    return nextLoad(url, context);
  },
});
`;
const esbuildHookImport = `data:text/javascript;base64,${Buffer.from(esbuildHookSource, 'utf8').toString('base64')}`;

const result = spawnSync(
  process.execPath,
  [
    '--import',
    'tsx',
    '--import',
    './scripts/test-css-hook.mts',
    '--import',
    esbuildHookImport,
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
