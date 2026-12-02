/**
 * @file 定义侧栏主导航注册表与分组模型，为后续独立任务场景页面预留声明式扩展入口。
 * @implementation 将常驻入口拆分为「工作场景（workspace）」与「工作台能力（manage）」两组，并预留可选 badge 字段，新增任务看板、新闻追踪、技术问答时仅需在注册表登记即可同步接入展开态与折叠态。
 * @updated 2026-12-02T03:42:00-06:00
 */
import { Bot, Clock, MessagesSquare, Puzzle, type LucideIcon } from 'lucide-react';
import type { View } from './store';

export type SidebarNavSection = 'workspace' | 'manage';

export type SidebarNavLabelKey =
  'links.chat' | 'links.extensions' | 'links.agents' | 'links.schedules';

export interface SidebarNavItem {
  readonly id: View;
  readonly section: SidebarNavSection;
  readonly labelKey: SidebarNavLabelKey;
  readonly Icon: LucideIcon;
  readonly enabled: boolean;
  readonly badge?: number | 'dot';
}

/**
 * 侧栏常驻导航注册表。
 * 后续新增「任务看板 / 新闻追踪 / 技术问答」等与对话平级的独立主页面时，
 * 在下方追加 `section: 'workspace'` 记录即可自动出现在工作场景分组与折叠态图标轨中。
 */
export const sidebarNavRegistry: readonly SidebarNavItem[] = [
  { id: 'chat', section: 'workspace', labelKey: 'links.chat', Icon: MessagesSquare, enabled: true },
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
