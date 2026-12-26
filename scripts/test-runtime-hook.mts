/**
 * @file 为前端 Node/Playwright 单元测试提供 esbuild 与 playwright-core 运行时加载钩子。
 * @implementation 通过 node:module registerHooks 为浏览器端 esbuild 打包注入默认 .css 空 loader 与 Monaco 入口别名，并为 Chromium 启动默认追加 --disable-webgl/--disable-webgl2（可通过 ATELIER_TEST_ENABLE_WEBGL=1 关闭）以保证跨平台确定性 DOM 渲染。
 * @updated 2026-12-25T20:36:00-08:00
 */
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export function resolveDefaultBrowserEsbuildAliases(repoRoot: string): Record<string, string> {
  return {
    'monaco-vim': resolve(repoRoot, 'node_modules/monaco-vim/dist/index.mjs'),
    'monaco-editor/esm/vs/editor/editor.api': resolve(
      repoRoot,
      'node_modules/monaco-editor/esm/vs/editor/editor.api.js',
    ),
    'monaco-editor/esm/vs/editor/common/commands/shiftCommand': resolve(
      repoRoot,
      'node_modules/monaco-editor/esm/vs/editor/common/commands/shiftCommand.js',
    ),
  };
}

const defaultAliases = resolveDefaultBrowserEsbuildAliases(root);
const esbuildShimUrl = pathToFileURL(
  resolve(root, 'scripts/__atelier_frontend_test_esbuild_shim__.mjs'),
).href;
const playwrightShimUrl = pathToFileURL(
  resolve(root, 'scripts/__atelier_frontend_test_playwright_shim__.mjs'),
).href;

const esbuildShimSource = [
  "import { createRequire } from 'node:module';",
  "const realEsbuild = createRequire(import.meta.url)('esbuild');",
  `const DEFAULT_ALIASES = ${JSON.stringify(defaultAliases)};`,
  'export function build(options) {',
  "  if (options && typeof options === 'object' && options.platform === 'browser' && options.bundle === true && options.write === false) {",
  '    return realEsbuild.build({',
  '      ...options,',
  "      loader: { '.css': 'empty', ...(options.loader ?? {}) },",
  '      alias: { ...DEFAULT_ALIASES, ...(options.alias ?? {}) },',
  '    });',
  '  }',
  '  return realEsbuild.build(options);',
  '}',
  'export const { context, transform, transformSync, formatMessages, formatMessagesSync, analyzeMetafile, analyzeMetafileSync, buildSync, initialize, stop, version } = realEsbuild;',
  'export default { ...realEsbuild, build };',
].join('\n');

const playwrightShimSource = [
  "import { createRequire } from 'node:module';",
  "const realPlaywright = createRequire(import.meta.url)('playwright-core');",
  "const extraArgs = process.env.ATELIER_TEST_ENABLE_WEBGL === '1' ? [] : ['--disable-webgl', '--disable-webgl2'];",
  'function wrapLaunch(originalLaunch) {',
  '  return function launch(options) {',
  "    const opts = options && typeof options === 'object' ? options : {};",
  '    const currentArgs = Array.isArray(opts.args) ? opts.args : [];',
  '    const mergedArgs = [...currentArgs];',
  '    for (const flag of extraArgs) {',
  '      if (!mergedArgs.includes(flag)) mergedArgs.push(flag);',
  '    }',
  '    return originalLaunch.call(this, { ...opts, args: mergedArgs });',
  '  };',
  '}',
  'export const chromium = new Proxy(realPlaywright.chromium, {',
  '  get(target, prop) {',
  "    if (prop === 'launch') return wrapLaunch(target.launch.bind(target));",
  '    const value = Reflect.get(target, prop, target);',
  "    return typeof value === 'function' ? value.bind(target) : value;",
  '  },',
  '});',
  'export const { firefox, webkit, selectors, devices, errors, request, _electron } = realPlaywright;',
  'export default { ...realPlaywright, chromium };',
].join('\n');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'esbuild' && context.parentURL !== esbuildShimUrl) {
      return { url: esbuildShimUrl, shortCircuit: true };
    }
    if (specifier === 'playwright-core' && context.parentURL !== playwrightShimUrl) {
      return { url: playwrightShimUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === esbuildShimUrl) {
      return { format: 'module', shortCircuit: true, source: esbuildShimSource };
    }
    if (url === playwrightShimUrl) {
      return { format: 'module', shortCircuit: true, source: playwrightShimSource };
    }
    return nextLoad(url, context);
  },
});
