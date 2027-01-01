/**
 * @file 集中登记前端工作台全部 localStorage 持久化键名与动态键构造函数。
 * @implementation 作为前端本地存储键的单一事实来源，按项目隔离多会话布局，同时保持既有键名向后兼容。
 * @updated 2027-01-01T16:42:40+08:00
 */
import { TERMINAL_DEFAULT_PROFILE_STORAGE_KEY } from '@shared/terminal/profiles';

export const STORAGE_KEYS = {
  // App shell, navigation & drafts
  lastSession: 'atelier-last-session',
  uiLanguage: 'atelier.ui-language.v1',
  orcaTheme: 'atelier.orca-theme.v1',
  uiTheme: 'atelier.ui-theme.v1',
  uiNotifications: 'atelier-ui-notifications-v1',
  desktopBrowserHomeUrl: 'atelier.desktopBrowser.homeUrl',

  // Workbench layout, plugins & quick actions
  pluginLayout: 'atelier.pluginLayout.v1',
  workbenchShell: 'atelier.workbenchShell.v1',
  preferredFileViewers: 'atelier.ide.preferredFileViewers.v1',
  quickActionsPinned: 'atelier.quick-actions.pinned.v1',
  quickActionsConfirmOverrides: 'atelier.quick-actions.confirm-overrides.v1',
  lastLocalPluginScanDir: 'atelier.plugins.lastLocalScanDir',

  // Feature preferences
  trustedProjectAdvisors: 'atelier:trusted-project-advisors:v1',
  modelUsageCounts: 'atelier:model-usage-counts:v1',
  gitBranchSort: 'atelier:git:branch-sort',
  gitRepository: 'atelier.git.repository',
  sessionDeletions: 'atelier:session-deletions',
  sidebarPreferences: 'atelier.sidebar.preferences.v1',
  ticketsDoneCollapsed: 'atelier.tickets.doneCollapsed',

  // Terminal preferences & legacy migration markers
  terminalDefaultProfile: TERMINAL_DEFAULT_PROFILE_STORAGE_KEY,
  terminalCopyOnSelect: 'atelier.terminal.copyOnSelect.v1',
  terminalQuickCommandsLegacy: 'atelier.terminal-quick-commands.v1',
  terminalQuickCommandsLegacyMigrated: 'atelier.terminal-quick-commands.migrated.v1',
} as const;

export type StaticStorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

export function storageKeyForSessionGrid(projectId: string): string {
  return `atelier.sessionGrid.v1:${projectId}`;
}

export function storageKeyForDraft(sessionId: string): string {
  return `atelier-draft:${sessionId}`;
}

export function storageKeyForNewSessionDraft(projectId: string): string {
  return `atelier-new-session:${projectId}`;
}

export function storageKeyForSideChatTabs(parentId: string): string {
  return `atelier:side-chat-tabs:${parentId}`;
}

export function readLocalStorageItem(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeLocalStorageItem(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Ignore storage quota or restricted environment errors.
  }
}

export function removeLocalStorageItem(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Ignore storage quota or restricted environment errors.
  }
}
