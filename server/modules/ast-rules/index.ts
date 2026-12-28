/**
 * @file 暴露 server/modules/ast-rules 的公共入口与具名导出，禁止通配重导出。
 * @implementation 聚合二进制解析、配置发现、统一子进程执行器、规则目录索引、扫描执行器与共享只读路径校验、增量过滤、写后自愈检查器与工作区结构化搜索替换的显式具名 API。
 * @updated 2026-12-28T03:14:00-08:00
 */
export { resolveBundledAstGrepBinary, type ResolveAstGrepBinaryOptions } from './binary.js';
export {
  discoverAstRulesConfig,
  resolveBuiltinAstRulesConfigPath,
  type AstRulesConfigSource,
  type DiscoverAstRulesConfigOptions,
  type DiscoveredAstRulesConfig,
  type ResolveBuiltinAstRulesConfigOptions,
} from './config-discovery.js';
export {
  computeChangedLineSpans,
  filterMatchesByChangedSpans,
  type ChangedLineSpan,
} from './delta-filter.js';
export {
  DEFAULT_POST_EDIT_TIMEOUT_MS,
  MAX_POST_EDIT_SNAPSHOT_ENTRIES,
  createAstPostEditInspector,
  type AstPostEditHookEvent,
  type AstPostEditInspector,
  type CreateAstPostEditInspectorOptions,
} from './post-edit-inspector.js';
export {
  DEFAULT_AST_GREP_KILL_GRACE_MS,
  DEFAULT_AST_GREP_MAX_STDERR_BYTES,
  DEFAULT_AST_GREP_MAX_STDOUT_BYTES,
  execAstGrepProcess,
  type ExecAstGrepProcessOptions,
  type ExecAstGrepProcessResult,
} from './process.js';
export {
  loadAstRuleCatalog,
  loadAstRuleMap,
  loadIndexedAstRulesFromConfig,
  normalizeCanonicalRuleId,
  parseAstRuleYamlDocuments,
  type IndexedAstRuleDocument,
} from './rule-catalog.js';
export {
  buildAstRuleYamlFromBeforeAfter,
  previewAstRule,
  type PreviewAstRuleParams,
} from './rule-builder.js';
export {
  DEFAULT_AST_SCAN_TIMEOUT_MS,
  MAX_AST_SCAN_BYTES,
  normalizeReadOnlyProjectRelativePath,
  resolveReadOnlyProjectFile,
  scanFileWithAstGrep,
  scanStdinWithAstGrep,
  toOneBasedLspRange,
  type AstGrepRawPosition,
  type AstGrepRawRange,
  type ReadOnlyProjectFileTarget,
  type ResolveReadOnlyProjectFileOptions,
  type ScanFileWithAstGrepOptions,
  type ScanStdinWithAstGrepOptions,
} from './runner.js';
export {
  expandAstSearchLanguages,
  isOverlyBroadAstPattern,
  replaceAstWorkspace,
  searchAstWorkspace,
  type ReplaceAstWorkspaceParams,
  type SearchAstWorkspaceParams,
} from './search.js';
