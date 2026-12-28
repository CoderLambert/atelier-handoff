/**
 * @file examples/plugins/code-explorer-ide/src/client/styles/index.ts
 * @implementation 聚合 Code Explorer IDE 客户端按功能域拆分的 CSS 样式片段，严格保持原始层叠顺序供 esbuild 文本加载器注入。
 * @updated 2026-12-26
 */

import tokensLayoutCss from './tokens-layout.css';
import rowsTreeCss from './rows-tree.css';
import sidebarExplorerCss from './sidebar-explorer.css';
import surfacesSearchCss from './surfaces-search.css';
import monacoProblemsCss from './monaco-problems.css';
import tabsReferencesCss from './tabs-references.css';
import polishA11yCss from './polish-a11y.css';
import treeCrudCss from './tree-crud.css';
import portalMenusCss from './portal-menus.css';
import tabBarBreadcrumbsCss from './tab-bar-breadcrumbs.css';
import searchReplaceCss from './search-replace.css';
import astSearchCss from './ast-search.css';
import quickOpenCss from './quick-open.css';
import outlinePanelCss from './outline-panel.css';
import aiQuoteActionsCss from './ai-quote-actions.css';
import extensionsCatalogCss from './extensions-catalog.css';
import extensionsDetailCss from './extensions-detail.css';
import mediaPreviewCss from './media-preview.css';
import multiselectCompareCss from './multiselect-compare.css';
import customLspModalCss from './custom-lsp-modal.css';
import lspLogsPickerCss from './lsp-logs-picker.css';
import lspProgressCss from './lsp-progress.css';
import timelineCss from './timeline.css';
import splitGroupsCss from './split-groups.css';
import astRulesModalCss from './ast-rules-modal.css';
import astCodeblockCss from './ast-codeblock.css';

export const pluginStylesText = [
  tokensLayoutCss,
  rowsTreeCss,
  sidebarExplorerCss,
  surfacesSearchCss,
  monacoProblemsCss,
  tabsReferencesCss,
  polishA11yCss,
  treeCrudCss,
  portalMenusCss,
  tabBarBreadcrumbsCss,
  searchReplaceCss,
  astSearchCss,
  quickOpenCss,
  outlinePanelCss,
  aiQuoteActionsCss,
  extensionsCatalogCss,
  extensionsDetailCss,
  mediaPreviewCss,
  multiselectCompareCss,
  customLspModalCss,
  lspLogsPickerCss,
  lspProgressCss,
  timelineCss,
  splitGroupsCss,
  astRulesModalCss,
  astCodeblockCss,
].join('\n\n');
