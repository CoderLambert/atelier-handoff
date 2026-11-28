/**
 * @file 定义开发和发行共用的 Electron 主进程打包选项。
 * @implementation 保留依赖的运行时名称，为 CommonJS 加载内置模块提供 require，并固定未分发的可选依赖的缺省行为。
 * @updated 2026-11-29T01:43:49+08:00
 */

export const desktopMainBuildOptions = {
  // node-fetch v2 checks the constructor name of grammY's AbortSignal.
  keepNames: true,
  banner: {
    js: "import { createRequire as atelierCreateRequire } from 'node:module'; const require = atelierCreateRequire(import.meta.url);",
  },
  alias: {
    'supports-color': './scripts/desktop-absent-optional-dependency.cts',
    encoding: './scripts/desktop-absent-optional-dependency.cts',
  },
};
