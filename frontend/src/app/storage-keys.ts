/**
 * @file 集中登记前端工作台全部 localStorage 持久化键名与动态键构造函数。
 * @implementation 作为前端本地存储键的单一事实来源，避免跨模块命名冲突与散落硬编码，同时保持既有键名向后兼容。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { TERMINAL_DEFAULT_PROFILE_STORAGE_KEY } from '@shared/terminal/profiles';

export const STORAGE_KEYS = {
  // App shell, navigation & drafts
  lastSession: 'atelier-last-session',
  uiLanguage: 'atelier.ui-language.v1',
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
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocalStorageItem(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or restricted environment errors.
  }
}

export function removeLocalStorageItem(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage quota or restricted environment errors.
  }
}
