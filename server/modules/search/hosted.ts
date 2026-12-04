/**
 * @file 模型托管联网搜索聚合门面，统一复导出目标解析与各协议后端实现。
 * @implementation 保持 router.ts 与 gateway-search.ts 的稳定导入面，将逻辑分别委托给 hosted-target、hosted-google、hosted-openai 与 hosted-anthropic。
 * @updated 2026-12-04T14:45:00+08:00
 */
export { searchWithAnthropic } from './hosted-anthropic.js';
export { searchWithGoogleGemini } from './hosted-google.js';
export { searchWithOpenAIResponses } from './hosted-openai.js';
export {
  applyHostedModelOverride,
  clearHostedSearchCaches,
  listHostedSearchProviders,
  resolveSearchTarget,
  supportsDirectHostedSearch,
} from './hosted-target.js';
