/**
 * @file 导出 shared/ast-rules 领域共享契约与常量（显式命名导出，零 export *）。
 * @implementation 聚合规则目录类型、本地偏好 DTO 与 Before/After 造规则预览契约。
 * @updated 2026-12-27T11:08:00-08:00
 */
export {
  astFixStrategySchema,
  astRuleLanguageSchema,
  astRuleMetadataSchema,
  astRulesCatalogResponseSchema,
  astRuleSummarySchema,
  astScanMatchSchema,
  type AstFixStrategy,
  type AstRuleLanguage,
  type AstRuleMetadata,
  type AstRulesCatalogResponse,
  type AstRuleSummary,
  type AstScanMatch,
} from './types.js';
export {
  AST_RULE_BLAST_RADIUS_WARNING_THRESHOLD,
  astRuleBlastRadiusMatchSchema,
  astRuleExamplePreviewSchema,
  astRuleIdSchema,
  astRulePreferenceSchema,
  astRulePreferencesResponseSchema,
  astRulePreferenceUpsertSchema,
  astRulePreviewRequestSchema,
  astRulePreviewResponseSchema,
  type AstRuleBlastRadiusMatch,
  type AstRuleExamplePreview,
  type AstRulePreference,
  type AstRulePreferencesResponse,
  type AstRulePreferenceUpsert,
  type AstRulePreviewRequest,
  type AstRulePreviewResponse,
} from './preferences.js';
