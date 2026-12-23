/**
 * @file 映射插件清单中的纯字符串图标名到 Lucide 图标组件。
 * @implementation 保持 shared/plugins 零 UI 依赖，在前端宿主层集中维护稳定图标表。
 * @updated 2026-12-21T03:30:00-08:00
 */
import {
  Blocks,
  Bot,
  Box,
  CheckSquare,
  ClipboardList,
  Clock,
  Code2,
  FileText,
  FolderGit2,
  GitBranch,
  Globe,
  KanbanSquare,
  Layers,
  MessagesSquare,
  PanelBottom,
  Puzzle,
  Search,
  Sparkles,
  TerminalSquare,
  Webhook,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { PluginIconName } from '@shared/plugins';

const PLUGIN_ICON_MAP: Readonly<Record<PluginIconName, LucideIcon>> = {
  'messages-square': MessagesSquare,
  'kanban-square': KanbanSquare,
  'folder-git-2': FolderGit2,
  'terminal-square': TerminalSquare,
  globe: Globe,
  puzzle: Puzzle,
  bot: Bot,
  clock: Clock,
  'clipboard-list': ClipboardList,
  sparkles: Sparkles,
  layers: Layers,
  box: Box,
  'check-square': CheckSquare,
  'file-text': FileText,
  wrench: Wrench,
  webhook: Webhook,
  'code-2': Code2,
  search: Search,
  'git-branch': GitBranch,
  'panel-bottom': PanelBottom,
  blocks: Blocks,
};

export function resolvePluginIcon(icon: PluginIconName): LucideIcon {
  return PLUGIN_ICON_MAP[icon] ?? Puzzle;
}
