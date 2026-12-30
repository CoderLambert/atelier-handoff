/**
 * @file 提供单接口导出（TypeScript 类型、Markdown 文档、OpenAPI 片段、脱敏 cURL、AI 提示词、多语言代码示例）与服务器 URL 切换的统一导出入口。
 * @implementation 聚合重导出 `endpoint-samples/docs.ts`、`code-samples.ts` 与 `server-url.ts`，保持既有导入路径 100% 兼容。
 * @updated 2026-12-29T23:25:00-08:00
 */
export {
  buildEndpointAiPrompt,
  buildEndpointCurl,
  exportEndpointAsMarkdown,
  exportEndpointAsOpenApiSnippet,
  exportEndpointAsTypeScript,
} from './endpoint-samples/docs.js';
export { buildEndpointCodeSample } from './endpoint-samples/code-samples.js';
export {
  matchEndpointServerUrl,
  replaceEndpointServerUrl,
} from './endpoint-samples/server-url.js';
