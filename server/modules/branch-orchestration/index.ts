/**
 * @file 导出并行分支编排服务端核心模块。
 * @implementation 暴露路径冲突雷达、越界改动检测与云端启动前 Git Preflight 校验。
 * @updated 2026-12-23T01:05:00+08:00
 */
export * from './conflict-radar.js';
export * from './git-preflight.js';
