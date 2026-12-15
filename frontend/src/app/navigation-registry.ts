/**
 * @file 定义全局一级导航注册表与分组模型，为后续独立任务场景页面预留声明式扩展入口。
 * @implementation 将常驻入口拆分为「工作场景（workspace）」与「工作台能力（manage）」两组，统一供 ActivityRail 消费，新增独立主页面时仅需在注册表登记即可自动接入。
 * @updated 2026-12-14T21:46:00-08:00
 */
import { Bot, Clock, KanbanSquare, MessagesSquare, Puzzle, type LucideIcon } from 'lucide-react';
import type { View } from './store';

export type PrimaryNavId = View | 'tickets';

export type SidebarNavSection = 'workspace' | 'manage';

export type SidebarNavLabelKey =
  'links.chat' | 'links.tickets' | 'links.extensions' | 'links.agents' | 'links.schedules';

export interface SidebarNavItem {
  readonly id: PrimaryNavId;
  readonly section: SidebarNavSection;
  readonly labelKey: SidebarNavLabelKey;
  readonly Icon: LucideIcon;
  readonly enabled: boolean;
  readonly badge?: number | 'dot';
}

/**
 * 全局一级导航注册表。
 * 后续新增与对话/工单平级的独立主页面时，在下方追加 `section: 'workspace'` 或 `'manage'` 记录即可自动出现在全局导航轨中。
 */
export const sidebarNavRegistry: readonly SidebarNavItem[] = [
  { id: 'chat', section: 'workspace', labelKey: 'links.chat', Icon: MessagesSquare, enabled: true },
  {
    id: 'tickets',
    section: 'workspace',
    labelKey: 'links.tickets',
    Icon: KanbanSquare,
    enabled: true,
  },
  {
    id: 'extensions',
    section: 'manage',
    labelKey: 'links.extensions',
    Icon: Puzzle,
    enabled: true,
  },
  { id: 'agents', section: 'manage', labelKey: 'links.agents', Icon: Bot, enabled: true },
  { id: 'schedules', section: 'manage', labelKey: 'links.schedules', Icon: Clock, enabled: true },
] as const;

export function getEnabledSidebarNavItems(
  section?: SidebarNavSection,
  registry: readonly SidebarNavItem[] = sidebarNavRegistry,
): readonly SidebarNavItem[] {
  return registry.filter((item) => item.enabled && (!section || item.section === section));
}
