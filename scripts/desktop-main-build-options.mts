/**
 * @file 定义开发和发行共用的 Electron 主进程打包选项。
 * @implementation 为内置模块的 CommonJS 加载提供 require，并固定未分发的可选依赖的缺省行为。
 * @updated 2026-11-29T01:26:03+08:00
 */

export const desktopMainBuildOptions = {
  banner: {
    js: "import { createRequire as atelierCreateRequire } from 'node:module'; const require = atelierCreateRequire(import.meta.url);",
  },
  alias: {
    'supports-color': './scripts/desktop-absent-optional-dependency.cts',
    encoding: './scripts/desktop-absent-optional-dependency.cts',
  },
};
