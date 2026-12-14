/**
 * @file 统一导出 Atelier 生成式 UI Catalog 契约、校验器与提示词辅助函数。
 * @implementation 保持 shared/ 层纯净，供服务端运行期工具与前端消息渲染共同引用。
 * @updated 2026-12-14T00:17:00-08:00
 */
export {
  ALLOWED_UI_ACTIONS,
  ALLOWED_UI_COMPONENTS,
  atelierUiCatalog,
  createTicketDraftActionParamsSchema,
  openPanelActionParamsSchema,
  UI_PANEL_ACTION_TARGETS,
  COMPONENT_SUPPORTED_EVENTS,
  RENDER_UI_SHORT_NAME,
  RENDER_UI_TOOL_NAME,
  type AtelierUiCatalog,
  type AtelierUiSpec,
  type CreateTicketDraftActionParams,
  type UiPanelActionTarget,
} from './catalog.js';
export {
  asRenderableSpec,
  isSafeHttpUrl,
  isSafeProjectRelativePath,
  MAX_UI_ELEMENTS,
  MAX_UI_SPEC_BYTES,
  MAX_UI_TREE_DEPTH,
  parseRenderUiTitleFromInput,
  parseRenderUiToolOutput,
  renderUiToolOutputSchema,
  validateUiSpec,
  type ParsedRenderUiOutput,
  type UiSpecValidationIssue,
  type UiSpecValidationResult,
} from './validate.js';
export {
  renderUiCatalogPromptReference,
  renderUiSystemGuidance,
  renderUiToolDescription,
} from './prompt.js';
export {
  MAX_STREAMING_UI_INPUT_CHARS,
  parsePartialJson,
  parseStreamingRenderUiInput,
  type StreamingRenderUiPreview,
} from './streaming.js';
export {
  compileUiTemplate,
  gitDiffReviewDataSchema,
  optionComparisonDataSchema,
  riskChecklistDataSchema,
  UI_TEMPLATE_IDS,
  type GitDiffReviewData,
  type OptionComparisonData,
  type RiskChecklistData,
  type TemplateCompileIssue,
  type TemplateCompileResult,
  type UiTemplateId,
} from './templates.js';
export {
  applyPartialUiSpecPatches,
  applyUiSpecPatches,
  isSafeJsonPointer,
  MAX_UI_PATCH_OPS,
  uiPatchesSchema,
  uiPatchOpSchema,
  type UiPatchOp,
} from './patch.js';
