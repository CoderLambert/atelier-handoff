/**
 * @file examples/plugins/api-studio/src/client/store/actions-ui.ts
 * @implementation API Studio 语言、侧边栏、分栏布局与弹窗状态切换动作。
 * @updated 2026-12-26T10:15:00-06:00
 */

import type { ApiStudioStoreController, StoreRuntime } from './types.js';

export type UiActionKeys =
  | 'setLocale'
  | 'toggleSidebar'
  | 'setSidebarMode'
  | 'setViewMode'
  | 'setTabSubView'
  | 'toggleTryItDrawer'
  | 'toggleSplitDirection'
  | 'setSplitRatio'
  | 'setActiveModal'
  | 'openExportCollectionModal'
  | 'openScopeDefaultsModal'
  | 'openDatasetRunModal';

export function createUiActions(
  runtime: StoreRuntime,
): Pick<ApiStudioStoreController['actions'], UiActionKeys> {
  return {
    setLocale(locale) {
      runtime.setState({ locale });
    },
    toggleSidebar() {
      runtime.setState({ sidebarCollapsed: !runtime.getState().sidebarCollapsed });
    },
    setSidebarMode(mode) {
      runtime.setState({ sidebarMode: mode });
    },
    setViewMode(mode) {
      const nextTabs = runtime.getState().activeTabId
        ? runtime
            .getState()
            .tabs.map((tab) =>
              tab.tabId === runtime.getState().activeTabId ? { ...tab, subView: mode } : tab,
            )
        : runtime.getState().tabs;
      runtime.setState({ viewMode: mode, tabs: nextTabs });
    },
    setTabSubView(tabId, subView) {
      const nextTabs = runtime
        .getState()
        .tabs.map((tab) => (tab.tabId === tabId ? { ...tab, subView } : tab));
      const nextViewMode =
        tabId === runtime.getState().activeTabId && (subView === 'doc' || subView === 'debug')
          ? subView
          : runtime.getState().viewMode;
      runtime.setState({ tabs: nextTabs, viewMode: nextViewMode });
    },
    toggleTryItDrawer(open) {
      runtime.setState({
        tryItDrawerOpen: typeof open === 'boolean' ? open : !runtime.getState().tryItDrawerOpen,
      });
    },
    toggleSplitDirection() {
      runtime.setState({
        splitDirection:
          runtime.getState().splitDirection === 'vertical' ? 'horizontal' : 'vertical',
      });
    },
    setSplitRatio(ratio) {
      const clamped = Math.max(0.2, Math.min(0.8, Number.isFinite(ratio) ? ratio : 0.5));
      runtime.setState({ splitRatio: clamped });
    },
    setActiveModal(modal) {
      runtime.setState({
        activeModal: modal,
        exportCollectionId:
          modal === 'export-collection' ? runtime.getState().exportCollectionId : null,
      });
    },
    openExportCollectionModal(collectionId) {
      runtime.setState({ activeModal: 'export-collection', exportCollectionId: collectionId });
    },
    openScopeDefaultsModal(target) {
      runtime.setState({ activeModal: 'scope-defaults', scopeDefaultsTarget: target });
    },
    openDatasetRunModal(target) {
      runtime.setState({ activeModal: 'run-dataset', datasetRunTarget: target });
    },
  };
}
