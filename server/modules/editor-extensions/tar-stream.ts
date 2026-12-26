/**
 * @file 编辑器扩展模块的 TAR 流式解包兼容入口（委托公共归档基础设施）。
 * @implementation 复用 server/infra/archives/archive-tar 基于 tar-stream 的流式解包器与路径安全归一化原语，消除重复手写 512B TAR 头解析代码。
 * @updated 2026-12-26T02:20:00-06:00
 */
export {
  extractTarGzStream,
  extractTarXzStream,
  sanitizeArchiveEntryPath,
} from '#server/infra/archives/archive-tar.js';
