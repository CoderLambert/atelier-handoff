/**
 * @file 统一快捷入口注册表：单源派生面板与子视图、聚合共享静态动作并提供确定性排序与条件求值。
 * @implementation 从 panels/registry.ts 的 manifest.views 单源展开面板项，消费 shared/actions 纯元数据并映射图标、展示面与用户描述，提供钉选与二次确认本地偏好读写。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  ClipboardList,
  Clock,
  Eraser,
  FolderGit2,
  GitBranch,
  GitCompareArrows,
  Globe,
  History,
  MessagesSquare,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  TerminalSquare,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  allWorkbenchActions,
  type ActionConfirmConfig,
  type ActionIconName,
  type QuickActionCondition,
  type QuickActionGroup,
  type WorkbenchActionTarget,
  type WorkbenchPanelId,
} from '@shared/actions';
import { pluginIdForActionTarget, pluginIdForPanel } from '@shared/plugins';
import type { PanelManifest } from '@/panel-sdk';
import { panels } from '../panels/registry';

export type { QuickActionCondition, QuickActionGroup };

export type QuickActionTarget =
  | WorkbenchActionTarget
  | {
      readonly kind: 'plugin-command';
      readonly pluginId: string;
      readonly commandId: string;
    };

export const ACTION_ICONS = {
  sparkles: Sparkles,
  'arrow-down': ArrowDown,
  'arrow-up': ArrowUp,
  'refresh-cw': RefreshCw,
  plus: Plus,
  eraser: Eraser,
  'git-branch': GitBranch,
  'git-compare-arrows': GitCompareArrows,
  history: History,
  'folder-git-2': FolderGit2,
  'terminal-square': TerminalSquare,
  globe: Globe,
  clock: Clock,
  'clipboard-list': ClipboardList,
  'messages-square': MessagesSquare,
  play: Play,
  bot: Bot,
  zap: Zap,
} satisfies Record<ActionIconName, LucideIcon>;

export function resolveActionIcon(icon: ActionIconName): LucideIcon {
  return ACTION_ICONS[icon] ?? Zap;
}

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
  title: string;
  shortTitle?: string;
  subtitle?: string;
  badge?: string;
  icon: LucideIcon;
  order: number;
  when: readonly QuickActionCondition[];
  disabledReasonKey?: string;
  confirm?: ActionConfirmConfig;
  requiresConfirm?: boolean;
  isPaused?: boolean;
  isSubView?: boolean;
  target: QuickActionTarget;
  source: 'panel' | 'schedule' | 'module' | 'plugin';
}

/** 不适合作为通用顶栏快捷入口的内置上下文面板 */
const EXCLUDED_PANEL_IDS = new Set<string>([
  'atelier.plan',
  'atelier.side-chat',
  'atelier.schedule',
]);

const PANEL_DESCRIPTION_KEYS: Partial<Record<WorkbenchPanelId, string>> = {
  'atelier.terminal': 'workbench:quickActions.panelDesc.terminal',
  'atelier.browser': 'workbench:quickActions.panelDesc.browser',
};

const GIT_SUBVIEW_SHORT_TITLE_KEYS: Record<string, string> = {
  files: 'workbench:quickActions.gitView.files',
  history: 'workbench:quickActions.gitView.history',
  worktrees: 'workbench:quickActions.gitView.worktrees',
};

type PanelTargetTab = Extract<WorkbenchActionTarget, { kind: 'panel' }>['tab'];

function asPanelTargetTab(id: string): PanelTargetTab {
  return id === 'files' || id === 'history' || id === 'worktrees' ? id : undefined;
}

const PINNED_STORAGE_KEY = STORAGE_KEYS.quickActionsPinned;
const CONFIRM_OVERRIDE_STORAGE_KEY = STORAGE_KEYS.quickActionsConfirmOverrides;

export function conditionsForPanel(panelId: string, scope: string): QuickActionCondition[] {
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

export function compareQuickActions(
  left: Pick<QuickActionItem, 'order' | 'id'>,
  right: Pick<QuickActionItem, 'order' | 'id'>,
): number {
  if (left.order !== right.order) return left.order - right.order;
  return left.id.localeCompare(right.id);
}

export function deriveStaticQuickActions(
  translate: (key: string) => string,
  options?: { isPluginEnabled?: (pluginId: string) => boolean },
): QuickActionItem[] {
  const isEnabled = options?.isPluginEnabled ?? (() => true);
  const items: QuickActionItem[] = [];

  for (const panel of Object.values(panels)) {
    const manifest: PanelManifest = panel.manifest;
    const { id, titleKey, scope, quickActionGroup, quickActionOrder, views } = manifest;
    if (EXCLUDED_PANEL_IDS.has(id)) continue;
    const ownerPluginId = pluginIdForPanel(id);
    if (ownerPluginId && !isEnabled(ownerPluginId)) continue;

    const panelId = id as WorkbenchPanelId;
    const when = conditionsForPanel(panelId, scope);
    const group: QuickActionGroup = quickActionGroup ?? 'tools';

    if (views?.length) {
      for (const sub of views) {
        const shortKey = GIT_SUBVIEW_SHORT_TITLE_KEYS[sub.id];
        items.push({
          id: `panel:${panelId}:${sub.id}`,
          group,
          title: translate(sub.titleKey),
          shortTitle: shortKey ? translate(shortKey) : undefined,
          icon: resolveActionIcon(sub.icon),
          order: 100 + (sub.order ?? 0),
          when,
          isSubView: true,
          target: { kind: 'panel', panelId, tab: asPanelTargetTab(sub.id) },
          source: 'panel',
        });
      }
      continue;
    }

    const descKey = PANEL_DESCRIPTION_KEYS[panelId];
    items.push({
      id: `panel:${panelId}`,
      group,
      title: translate(titleKey),
      subtitle: descKey ? translate(descKey) : undefined,
      icon: panel.icon,
      order: quickActionOrder ?? 100,
      when,
      target: { kind: 'panel', panelId },
      source: 'panel',
    });
  }

  for (const contrib of allWorkbenchActions) {
    if (!contrib.exposure.some((item) => item === 'ui')) continue;
    if (contrib.surfaces && !contrib.surfaces.includes('quick-actions')) continue;
    const ownerPluginId = pluginIdForActionTarget(contrib.target, contrib.pluginId);
    if (ownerPluginId && !isEnabled(ownerPluginId)) continue;
    items.push({
      id: contrib.id,
      group: contrib.group,
      title: translate(contrib.titleKey),
      subtitle: contrib.descriptionKey ? translate(contrib.descriptionKey) : undefined,
      icon: resolveActionIcon(contrib.icon),
      order: contrib.order ?? 50,
      when: contrib.when ?? [],
      confirm: contrib.confirm,
      requiresConfirm: Boolean(contrib.confirm),
      target: contrib.target,
      source: 'module',
    });
  }

  return items.sort(compareQuickActions);
}

export function evaluateQuickActionWhen(
  conditions: readonly QuickActionCondition[],
  ctx: QuickActionContext,
  disabledReasonKey?: string,
): { ok: boolean; reasonKey?: string } {
  if (disabledReasonKey) {
    return { ok: false, reasonKey: disabledReasonKey };
  }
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

export function readQuickActionConfirmOverrides(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(CONFIRM_OVERRIDE_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'boolean') result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

export function writeQuickActionConfirmOverrides(
  overrides: Readonly<Record<string, boolean>>,
): void {
  try {
    window.localStorage.setItem(CONFIRM_OVERRIDE_STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export type QuickActionTab = 'all' | QuickActionGroup;
export const QUICK_ACTION_GROUP_ORDER: readonly QuickActionGroup[] = ['git', 'tools', 'automation'];
export const QUICK_ACTION_TAB_ORDER: readonly QuickActionTab[] = [
  'all',
  'git',
  'tools',
  'automation',
];

export function filterQuickActionGroups(
  actions: readonly QuickActionItem[],
  options: { query: string; activeTab: QuickActionTab },
): Array<{ group: QuickActionGroup; items: QuickActionItem[] }> {
  const normalized = options.query.trim().toLowerCase();
  const matched = actions.filter((item) => {
    if (!normalized) {
      return options.activeTab === 'all' || item.group === options.activeTab;
    }
    return (
      item.title.toLowerCase().includes(normalized) ||
      (item.shortTitle?.toLowerCase().includes(normalized) ?? false) ||
      (item.subtitle?.toLowerCase().includes(normalized) ?? false) ||
      (item.badge?.toLowerCase().includes(normalized) ?? false)
    );
  });
  return QUICK_ACTION_GROUP_ORDER.map((group) => ({
    group,
    items: matched.filter((item) => item.group === group),
  })).filter((section) => section.items.length > 0);
}
