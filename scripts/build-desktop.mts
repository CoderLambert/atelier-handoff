/**
 * @file 构建桌面主进程和预加载脚本。
 * @implementation 独立构建桌面主进程、工作台桥接与外部预览滚轮监听。
 * @updated 2027-01-02T13:58:27+08:00
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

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
    outfile: 'dist/desktop/main.mjs',
  }),
  build({
    ...base,
    external: [...base.external],
    entryPoints: ['desktop/preload.cts'],
    format: 'cjs',
    outfile: 'dist/desktop/preload.cjs',
  }),
  build({
    ...base,
    external: [...base.external],
    entryPoints: ['desktop/browser/preview-wheel.cts'],
    format: 'cjs',
    outfile: 'dist/desktop/preview-wheel.cjs',
  }),
]);
