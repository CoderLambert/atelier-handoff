/**
 * @file 构建桌面主进程和预加载脚本。
 * @implementation 使用 esbuild 输出 ESM 主进程和 CommonJS 预加载包，为主进程应用共享构建选项。
 * @updated 2026-11-29T01:27:00+08:00
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { desktopMainBuildOptions } from './desktop-main-build-options.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = {
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  target: 'node24',
  external: ['electron'],
  sourcemap: true,
} as const;

await Promise.all([
  build({
    ...base,
    external: [...base.external],
    entryPoints: ['desktop/main.mts'],
    format: 'esm',
    ...desktopMainBuildOptions,
    outfile: 'dist/desktop/main.mjs',
  }),
  build({
    ...base,
    external: [...base.external],
    entryPoints: ['desktop/preload.cts'],
    format: 'cjs',
    outfile: 'dist/desktop/preload.cjs',
  }),
]);
