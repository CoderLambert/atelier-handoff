/**
 * @file examples/plugins/api-studio/src/client/styles/index.ts
 * @implementation 聚合 API Studio 客户端按功能域拆分的 CSS 样式片段，严格保持原始层叠顺序供 esbuild 文本加载器注入。
 * @updated 2026-12-26
 */

import baseAndShellCss from './base-and-shell.css';
import docAndTryItCss from './doc-and-try-it.css';
import hubImportAndDiffCss from './hub-import-and-diff.css';
import protocolsCss from './protocols.css';
import workbenchV2Css from './workbench-v2.css';
import responseAndRequestToolsCss from './response-and-request-tools.css';
import designModelsAndGuardrailsCss from './design-models-and-guardrails.css';
import authMockDiffAndControlsCss from './auth-mock-diff-and-controls.css';

export const stylesText = [
  baseAndShellCss,
  docAndTryItCss,
  hubImportAndDiffCss,
  protocolsCss,
  workbenchV2Css,
  responseAndRequestToolsCss,
  designModelsAndGuardrailsCss,
  authMockDiffAndControlsCss,
].join('\n\n');
