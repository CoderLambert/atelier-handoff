/**
 * @file 提供 Code Explorer IDE 全局快捷键匹配、列表键盘导航与 DOM 焦点辅助函数 barrel 入口。
 * @implementation 按职责聚合重导出 keyboard/ 下的快捷键、列表导航与 DOM 焦点子模块，保持对外导出兼容。
 * @updated 2026-12-29T23:25:00-08:00
 */

export {
  type DialogQueryRootLike,
  type ModalDialogElementLike,
  copyPathWithToast,
  detectMacPlatform,
  focusMonacoEditorInput,
  isModalDialogOpenInDom,
  isNonEditorEditableTarget,
  isWorkbenchVisibleInDom,
  shouldRenderTabBar,
  shouldShowTabBarOverflow,
} from './keyboard/dom-focus.js';

export { type ListNavigationResult, resolveListNavigationKey } from './keyboard/list-nav.js';

export {
  type EditorShortcutBindingLike,
  type EditorShortcutPreferencesLike,
  type EditorTabShortcutAction,
  type HistoryNavigationDirection,
  type IdeShortcutAction,
  type IdeShortcutEventLike,
  formatEditorShortcutHint,
  isGoToLineShortcut,
  matchEditorTabShortcut,
  matchHistoryNavigationMouseButton,
  matchHistoryNavigationShortcut,
  matchIdeShortcut,
} from './keyboard/shortcuts.js';
