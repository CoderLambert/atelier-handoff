/**
 * @file 提供子代理只读目录入口。
 * @implementation 仅公开目录投影及工具预览，不暴露磁盘读取和原始指令。
 * @updated 2026-12-31T21:30:00+08:00
 */
export { listSubagents } from './registry.js';
export { previewTools } from './tool-preview.js';
