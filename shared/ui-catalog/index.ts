/**
 * @file 统一导出 Atelier 生成式 UI Catalog 契约、校验器与提示词辅助函数。
 * @implementation 保持 shared/ 层纯净，供服务端运行期工具与前端消息渲染共同引用。
 * @updated 2026-12-10T08:20:00-08:00
 */
export {
  ALLOWED_UI_ACTIONS,
  ALLOWED_UI_COMPONENTS,
  atelierUiCatalog,
  COMPONENT_SUPPORTED_EVENTS,
  RENDER_UI_SHORT_NAME,
  RENDER_UI_TOOL_NAME,
  type AtelierUiCatalog,
  type AtelierUiSpec,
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
