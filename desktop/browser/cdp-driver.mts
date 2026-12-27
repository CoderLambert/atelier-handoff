/**
 * @file 封装原生浏览器 CDP 键鼠交互、滚动、悬停、下拉选择、等待与截图驱动。
 * @implementation 作为薄出口聚合 desktop/browser/cdp-driver/ 子模块（core、actions、page-helpers）与快照入口，保持既有导出签名完全兼容。
 * @updated 2026-12-27T04:05:00-06:00
 */
import {
  snapshotAccessibilityTree,
  type BrowserRefTarget,
  type CdpCommandSender,
} from './cdp-snapshot.mjs';
import {
  executeCdpClick,
  executeCdpFillForm,
  executeCdpHover,
  executeCdpPressKey,
  executeCdpScroll,
  executeCdpSelectOption,
  executeCdpType,
} from './cdp-driver/actions.mjs';
import {
  withExpectedKey,
  withExpectedMouse,
  type CdpExpectedInputHooks,
  type CdpTabSession,
} from './cdp-driver/core.mjs';
import {
  executeCdpScreenshot,
  executeCdpWaitFor,
  formatPendingDialogNotice,
  parseJavascriptDialogOpening,
  type PendingBrowserDialog,
} from './cdp-driver/page-helpers.mjs';

export {
  executeCdpClick,
  executeCdpFillForm,
  executeCdpHover,
  executeCdpPressKey,
  executeCdpScreenshot,
  executeCdpScroll,
  executeCdpSelectOption,
  executeCdpType,
  executeCdpWaitFor,
  formatPendingDialogNotice,
  parseJavascriptDialogOpening,
  snapshotAccessibilityTree,
  withExpectedKey,
  withExpectedMouse,
  type BrowserRefTarget,
  type CdpCommandSender,
  type CdpExpectedInputHooks,
  type CdpTabSession,
  type PendingBrowserDialog,
};
