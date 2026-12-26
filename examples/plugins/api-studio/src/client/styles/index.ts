/**
 * @file examples/plugins/api-studio/src/client/styles/index.ts
 * @implementation 聚合 API Studio 客户端按单一职责拆分的 CSS 样式片段，严格保持原始层叠顺序供 esbuild 文本加载器注入。
 * @updated 2026-12-26
 */

import shellCss from './shell.css';
import workbenchCss from './workbench.css';
import docViewCss from './doc-view.css';
import tryItDrawerCss from './try-it-drawer.css';
import docActionsCss from './doc-actions.css';
import a11yPolishCss from './a11y-polish.css';
import apiHubCss from './api-hub.css';
import importExportCss from './import-export.css';
import specDiffCss from './spec-diff.css';
import protocolsCss from './protocols.css';
import workbenchV2Css from './workbench-v2.css';
import jsonTreeViewerCss from './json-tree-viewer.css';
import cookieManagerCss from './cookie-manager.css';
import requestPipelineCss from './request-pipeline.css';
import designViewCss from './design-view.css';
import guardrailsCss from './guardrails.css';
import projectSwitcherCss from './project-switcher.css';
import dataModelsCss from './data-models.css';
import authOauthCss from './auth-oauth.css';
import mockExpectationsCss from './mock-expectations.css';
import responseDiffLoadCss from './response-diff-load.css';
import studioSelectCss from './studio-select.css';
import formControlsCss from './form-controls.css';
import designRefPreviewCss from './design-ref-preview.css';

export const stylesText = [
  shellCss,
  workbenchCss,
  docViewCss,
  tryItDrawerCss,
  docActionsCss,
  a11yPolishCss,
  apiHubCss,
  importExportCss,
  specDiffCss,
  protocolsCss,
  workbenchV2Css,
  jsonTreeViewerCss,
  cookieManagerCss,
  requestPipelineCss,
  designViewCss,
  guardrailsCss,
  projectSwitcherCss,
  dataModelsCss,
  authOauthCss,
  mockExpectationsCss,
  responseDiffLoadCss,
  studioSelectCss,
  formControlsCss,
  designRefPreviewCss,
].join('\n\n');
