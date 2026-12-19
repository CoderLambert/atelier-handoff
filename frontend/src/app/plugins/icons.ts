/**
 * @file 映射插件清单中的纯字符串图标名到 Lucide 图标组件。
 * @implementation 保持 shared/plugins 零 UI 依赖，在前端宿主层集中维护稳定图标表。
 * @updated 2026-12-17T11:48:00+08:00
 */
import {
  Bot,
  Box,
  CheckSquare,
  ClipboardList,
  Clock,
  FileText,
  FolderGit2,
  Globe,
  KanbanSquare,
  Layers,
  MessagesSquare,
  Puzzle,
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
};

export function resolvePluginIcon(icon: PluginIconName): LucideIcon {
  return PLUGIN_ICON_MAP[icon] ?? Puzzle;
}
