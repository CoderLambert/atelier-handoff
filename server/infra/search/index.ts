/**
 * @file 导出基础设施层 Ripgrep 工作区搜索引擎公共接口。
 * @implementation 统一暴露 Ripgrep 参数构造、NDJSON 行解析、流式全文搜索与文件索引函数及纯数据结构类型，保持零领域模块依赖。
 * @updated 2026-12-26T07:25:00-06:00
 */
export {
  buildRipgrepArgs,
  parseRipgrepJsonLine,
  runRipgrepListFiles,
  runRipgrepSearch,
  type RipgrepListFilesParams,
  type RipgrepListFilesResult,
  type RipgrepSearchMatch,
  type RipgrepSearchOptions,
  type RipgrepSearchParams,
  type RipgrepSearchResult,
} from './ripgrep-search.js';
