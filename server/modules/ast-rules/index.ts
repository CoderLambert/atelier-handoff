/**
 * @file 暴露 server/modules/ast-rules 的公共入口与具名导出，禁止通配重导出。
 * @implementation 聚合二进制解析、配置发现、规则目录索引与扫描执行器的显式具名 API。
 * @updated 2026-12-27T08:56:00-08:00
 */
export { resolveBundledAstGrepBinary, type ResolveAstGrepBinaryOptions } from './binary.js';
export {
  discoverAstRulesConfig,
  resolveBuiltinAstRulesConfigPath,
  type AstRulesConfigSource,
  type DiscoverAstRulesConfigOptions,
  type DiscoveredAstRulesConfig,
} from './config-discovery.js';
export {
  loadAstRuleCatalog,
  loadAstRuleMap,
  loadIndexedAstRulesFromConfig,
  normalizeCanonicalRuleId,
  parseAstRuleYamlDocuments,
  type IndexedAstRuleDocument,
} from './rule-catalog.js';
export {
  DEFAULT_AST_SCAN_TIMEOUT_MS,
  MAX_AST_SCAN_BYTES,
  scanFileWithAstGrep,
  scanStdinWithAstGrep,
  toOneBasedLspRange,
  type AstGrepRawPosition,
  type AstGrepRawRange,
  type ScanFileWithAstGrepOptions,
  type ScanStdinWithAstGrepOptions,
} from './runner.js';
