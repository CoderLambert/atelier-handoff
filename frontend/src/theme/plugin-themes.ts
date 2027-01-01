/**
 * @file 管理已安装 Orca 插件贡献的颜色主题。
 * @implementation 从工作区当前启用的清单派生可选项，保存选择并在停用或切换内置皮肤时恢复工作台与终端。
 * @updated 2027-01-01T18:52:00+08:00
 */
import { useSyncExternalStore } from 'react';
import type { OrcaTheme } from '@shared/plugins/orca-conversion';
import { defaultUiTheme, type UiTheme } from '@shared/desktop/ui-theme';
import {
  STORAGE_KEYS,
  readLocalStorageItem,
  writeLocalStorageItem,
  removeLocalStorageItem,
} from '@/app/storage-keys';

interface ThemeOption {
  key: string;
  plugin: string;
  theme: OrcaTheme;
}
const listeners = new Set<() => void>();
let options: ThemeOption[] = [];
let selected: string | undefined;
let initialized = false;
let base: UiTheme = defaultUiTheme;
let snapshot = { options, active: undefined as ThemeOption | undefined };
const replaced = new Map<string, string>();
export function subscribePluginThemes(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}
function render(forceBase = false) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const hadOrcaTheme = Boolean(root.dataset.orcaTheme) || replaced.size > 0;
  for (const [key, prior] of replaced) {
    if (prior) root.style.setProperty(key, prior);
    else root.style.removeProperty(key);
  }
  replaced.clear();
  const active = options.find((o) => o.key === selected);
  if (active) {
    root.dataset.theme = active.theme.mode === 'dark' ? 'midnight' : 'obsidian';
    root.dataset.orcaTheme = active.key;
    const colors = {
      ...active.theme.tokens,
      '--ui-terminal-bg': active.theme.terminal.background,
      '--ui-terminal-fg': active.theme.terminal.foreground,
    };
    for (const [key, color] of Object.entries(colors)) {
      if (!color) continue;
      replaced.set(key, root.style.getPropertyValue(key));
      root.style.setProperty(key, color);
    }
  } else {
    delete root.dataset.orcaTheme;
    if (forceBase || hadOrcaTheme) {
      root.dataset.theme = base;
    }
  }
  snapshot = { options, active };
  for (const notify of listeners) notify();
}
export function applyBaseTheme(theme: UiTheme) {
  base = theme;
  render(true);
}
export function selectPluginTheme(key?: string) {
  if (key && !options.some((o) => o.key === key)) return;
  initialized = true;
  selected = key;
  if (key) writeLocalStorageItem(STORAGE_KEYS.orcaTheme, key);
  else removeLocalStorageItem(STORAGE_KEYS.orcaTheme);
  render();
}
export function syncPluginThemes(next: ThemeOption[]) {
  options = next;
  if (!initialized) {
    initialized = true;
    selected = readLocalStorageItem(STORAGE_KEYS.orcaTheme) ?? undefined;
  }
  if (selected && !next.some((o) => o.key === selected)) {
    selectPluginTheme();
    return;
  }
  render();
}
export function activeTerminalColors() {
  return snapshot.active?.theme.terminal;
}
export function usePluginThemes() {
  return useSyncExternalStore(
    subscribePluginThemes,
    () => snapshot,
    () => snapshot,
  );
}
