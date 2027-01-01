/**
 * @file 分派源码编辑器的宿主 Vim 命令。
 * @implementation 按完整命令类型分派，通过最新宿主回调执行动作并委托布局专属关闭操作。
 * @updated 2027-01-01T21:50:41+08:00
 */
import type { AtelierEditorVimCommand, AtelierHostSDK } from '@atelier/plugin-sdk';
import { PLUGIN_ID, type EditorTabsActions } from '../types';

interface VimCommandActions {
  saveAll: () => void | Promise<void>;
  closeTab: () => void;
  navigate: (direction: 'back' | 'forward') => void;
  openQuickOpen: () => void | Promise<unknown>;
  openWorkspaceSearch: () => void | Promise<unknown>;
  focusExplorer: () => void;
  cycleTab: (direction: 'next' | 'prev') => void;
  openVimCheatsheet: () => void;
}

function dispatchVimCommand(command: AtelierEditorVimCommand, actions: VimCommandActions): void {
  switch (command) {
    case 'save-all':
      void actions.saveAll();
      return;
    case 'close-tab':
      actions.closeTab();
      return;
    case 'nav-back':
      actions.navigate('back');
      return;
    case 'nav-forward':
      actions.navigate('forward');
      return;
    case 'quick-open':
      void actions.openQuickOpen();
      return;
    case 'workspace-search':
      void actions.openWorkspaceSearch();
      return;
    case 'focus-explorer':
      actions.focusExplorer();
      return;
    case 'next-tab':
      actions.cycleTab('next');
      return;
    case 'prev-tab':
      actions.cycleTab('prev');
      return;
    case 'open-vim-cheatsheet':
      actions.openVimCheatsheet();
      return;
    default: {
      const exhaustiveCheck: never = command;
      void exhaustiveCheck;
    }
  }
}

interface EditorVimCommandBindings {
  sdkRef: { readonly current: AtelierHostSDK };
  editorTabsRef: { readonly current: Pick<EditorTabsActions, 'cycleTab'> };
  handleSaveAllDirtyTabsRef: { readonly current: VimCommandActions['saveAll'] };
  executeHistoryNavigation: VimCommandActions['navigate'];
  closeTab: VimCommandActions['closeTab'];
  openVimCheatsheet: VimCommandActions['openVimCheatsheet'];
}

export function dispatchEditorVimCommand(
  command: AtelierEditorVimCommand,
  {
    sdkRef,
    editorTabsRef,
    handleSaveAllDirtyTabsRef,
    executeHistoryNavigation,
    closeTab,
    openVimCheatsheet,
  }: EditorVimCommandBindings,
): void {
  dispatchVimCommand(command, {
    saveAll: () => handleSaveAllDirtyTabsRef.current(),
    closeTab,
    navigate: executeHistoryNavigation,
    openQuickOpen: () => sdkRef.current.commands.execute(`${PLUGIN_ID}:quick-open`),
    openWorkspaceSearch: () => sdkRef.current.commands.execute(`${PLUGIN_ID}:open-search`),
    focusExplorer: () => sdkRef.current.ui.focusSlot?.('ide-sidebar', 'file-tree'),
    cycleTab: (direction) => editorTabsRef.current.cycleTab(direction),
    openVimCheatsheet,
  });
}
