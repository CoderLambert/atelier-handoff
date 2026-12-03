/**
 * @file 统一快捷入口注册表：自动派生面板入口、支持子视图与约定式模块自发现。
 * @implementation 以 panels/registry.ts 为单一事实源自动生成面板快捷项，并通过 import.meta.glob 收集模块自声明动作，同时提供声明式 when 条件求值与本地钉选持久化。
 * @updated 2026-12-03T05:10:00-06:00
 */
import {
  FolderGit2,
  GitCompareArrows,
  History,
  type LucideIcon,
} from 'lucide-react';
import { panels } from '../panels/registry';

export type QuickActionCondition =
  | 'hasSession'
  | 'hasSnapshot'
  | 'projectAvailable'
  | 'notGitBusy'
  | 'terminalReady';

export type QuickActionGroup = 'automation' | 'git' | 'tools';

export type QuickActionTarget =
  | { kind: 'panel'; panelId: string; tab?: 'files' | 'history' | 'worktrees'; panelAction?: string }
  | { kind: 'schedule-run'; taskId: string }
  | { kind: 'view'; view: 'chat' | 'schedules' | 'extensions' | 'agents' | 'settings' };

export interface QuickActionContext {
  hasSession: boolean;
  hasSnapshot: boolean;
  projectAvailable: boolean;
  gitBusy: boolean;
  terminalLoading: boolean;
}

export interface QuickActionItem {
  id: string;
  group: QuickActionGroup;
  /** 纯文本标题（动态任务）或翻译键（面板/模块动作） */
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  when: readonly QuickActionCondition[];
  target: QuickActionTarget;
  source: 'panel' | 'schedule' | 'module';
}

export interface ModuleQuickActionContribution {
  id: string;
  group: QuickActionGroup;
  titleKey: string;
  icon: LucideIcon;
  when?: readonly QuickActionCondition[];
  target: QuickActionTarget;
}

interface PanelSubViewDescriptor {
  tab: 'files' | 'history' | 'worktrees';
  titleKey: string;
  icon: LucideIcon;
}

const PANEL_SUB_VIEWS: Record<string, readonly PanelSubViewDescriptor[]> = {
  'atelier.git': [
    { tab: 'files', titleKey: 'workbench:quickActions.gitChanges', icon: GitCompareArrows },
    { tab: 'history', titleKey: 'workbench:quickActions.gitHistory', icon: History },
    { tab: 'worktrees', titleKey: 'workbench:quickActions.gitWorktrees', icon: FolderGit2 },
  ],
};

/** 不适合作为通用顶栏快捷入口的内置上下文面板 */
const EXCLUDED_PANEL_IDS = new Set(['atelier.plan', 'atelier.side-chat', 'atelier.schedule']);

const PINNED_STORAGE_KEY = 'atelier.quick-actions.pinned.v1';

const discoveredModules = import.meta.glob<{
  quickActions?: readonly ModuleQuickActionContribution[];
}>('../../features/**/quick-actions.ts', { eager: true });

function conditionsForPanel(panelId: string, scope: string): QuickActionCondition[] {
  if (panelId === 'atelier.terminal') {
    return ['hasSession', 'hasSnapshot', 'notGitBusy', 'terminalReady'];
  }
  if (panelId === 'atelier.browser') {
    return ['hasSession', 'projectAvailable', 'notGitBusy'];
  }
  if (scope === 'session') return ['hasSession', 'hasSnapshot', 'notGitBusy'];
  if (scope === 'project') return ['projectAvailable', 'notGitBusy'];
  return ['notGitBusy'];
}

export function deriveStaticQuickActions(
  translate: (key: string) => string,
): QuickActionItem[] {
  const items: QuickActionItem[] = [];

  for (const panel of Object.values(panels)) {
    const { id, titleKey, scope } = panel.manifest;
    if (EXCLUDED_PANEL_IDS.has(id)) continue;

    const when = conditionsForPanel(id, scope);
    const subViews = PANEL_SUB_VIEWS[id];
    if (subViews?.length) {
      for (const sub of subViews) {
        items.push({
          id: `panel:${id}:${sub.tab}`,
          group: id === 'atelier.git' ? 'git' : 'tools',
          title: translate(sub.titleKey),
          subtitle: translate('workbench:quickActions.sourcePanel'),
          icon: sub.icon,
          when,
          target: { kind: 'panel', panelId: id, tab: sub.tab },
          source: 'panel',
        });
      }
      continue;
    }

    items.push({
      id: `panel:${id}`,
      group: 'tools',
      title: translate(titleKey),
      subtitle: translate('workbench:quickActions.sourcePanel'),
      icon: panel.icon,
      when,
      target: { kind: 'panel', panelId: id },
      source: 'panel',
    });
  }

  for (const mod of Object.values(discoveredModules)) {
    for (const contrib of mod.quickActions ?? []) {
      items.push({
        id: contrib.id,
        group: contrib.group,
        title: translate(contrib.titleKey),
        subtitle: translate('workbench:quickActions.sourceModule'),
        icon: contrib.icon,
        when: contrib.when ?? [],
        target: contrib.target,
        source: 'module',
      });
    }
  }

  return items;
}

export function evaluateQuickActionWhen(
  conditions: readonly QuickActionCondition[],
  ctx: QuickActionContext,
): { ok: boolean; reasonKey?: string } {
  for (const cond of conditions) {
    if (cond === 'hasSession' && !ctx.hasSession) {
      return { ok: false, reasonKey: 'quickActions.reason.noSession' };
    }
    if (cond === 'hasSnapshot' && !ctx.hasSnapshot) {
      return { ok: false, reasonKey: 'quickActions.reason.noSession' };
    }
    if (cond === 'projectAvailable' && !ctx.projectAvailable) {
      return { ok: false, reasonKey: 'quickActions.reason.noProject' };
    }
    if (cond === 'notGitBusy' && ctx.gitBusy) {
      return { ok: false, reasonKey: 'quickActions.reason.gitBusy' };
    }
    if (cond === 'terminalReady' && ctx.terminalLoading) {
      return { ok: false, reasonKey: 'quickActions.reason.terminalLoading' };
    }
  }
  return { ok: true };
}

export function readPinnedQuickActionIds(): string[] {
  try {
    const raw = window.localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export function writePinnedQuickActionIds(ids: readonly string[]): void {
  try {
    window.localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}
