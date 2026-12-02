/**
 * @file 定义侧栏主导航注册表与分组模型，为后续独立任务场景页面预留声明式扩展入口。
 * @implementation 按分组（primary / system）与启用开关维护导航项，新增任务看板、新闻追踪、技术问答等独立视图时仅需在注册表登记即可自动接入展开态与折叠态侧栏。
 * @updated 2026-12-02T02:40:00-06:00
 */
import { Bot, Clock, MessagesSquare, Puzzle, type LucideIcon } from 'lucide-react';
import type { View } from './store';

export type SidebarNavSection = 'primary' | 'system';

export type SidebarNavLabelKey =
  'links.chat' | 'links.extensions' | 'links.agents' | 'links.schedules';

export interface SidebarNavItem {
  readonly id: View;
  readonly section: SidebarNavSection;
  readonly labelKey: SidebarNavLabelKey;
  readonly Icon: LucideIcon;
  readonly enabled: boolean;
}

/**
 * 侧栏常驻主导航注册表。
 * 后续新增「任务看板 / 新闻追踪 / 技术问答」等与对话平级的独立页面时：
 * 1. 在 `store.ts` 的 `View` 与 `workspace-state.ts` 的 `collectionPaths` 注册路由；
 * 2. 在 `shared/i18n/catalogs/navigation.ts` 补充词条；
 * 3. 在下方数组中追加一条 `section: 'primary'` 记录即可自动出现在展开态列表与折叠态图标轨中。
 */
export const sidebarNavRegistry: readonly SidebarNavItem[] = [
  { id: 'chat', section: 'primary', labelKey: 'links.chat', Icon: MessagesSquare, enabled: true },
  {
    id: 'extensions',
    section: 'primary',
    labelKey: 'links.extensions',
    Icon: Puzzle,
    enabled: true,
  },
  { id: 'agents', section: 'primary', labelKey: 'links.agents', Icon: Bot, enabled: true },
  { id: 'schedules', section: 'primary', labelKey: 'links.schedules', Icon: Clock, enabled: true },
] as const;

export function getEnabledSidebarNavItems(
  section?: SidebarNavSection,
  registry: readonly SidebarNavItem[] = sidebarNavRegistry,
): readonly SidebarNavItem[] {
  return registry.filter((item) => item.enabled && (!section || item.section === section));
}
