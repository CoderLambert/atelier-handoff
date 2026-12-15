/**
 * @file 定义快捷命令的展示契约。
 * @implementation 用稳定命令标识映射双语标签与图标，覆盖全局快捷导航、面板切换及统一快捷入口。
 * @updated 2026-12-14T23:06:00-08:00
 */
import {
  ArrowDown,
  ArrowUp,
  GitBranch,
  Globe,
  Kanban,
  Keyboard,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Settings2,
  Terminal,
  TextCursorInput,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useUiTranslation } from '@/i18n';

export interface ShortcutCommand {
  id: string;
  label: string;
  description?: string;
  icon?: LucideIcon;
  available: boolean;
  run: () => void;
}

export function useShortcutCommandLabels() {
  const { t } = useUiTranslation('shortcuts');
  return {
    'shortcuts.navigator': { label: t('navigatorTitle'), icon: Keyboard },
    'quickActions.open': { label: t('command.quickActions'), icon: Zap },
    'view.chat': { label: t('command.viewChat'), icon: MessageSquare },
    'view.tickets': { label: t('command.viewTickets'), icon: Kanban },
    'tickets.create': { label: t('command.ticketsCreate'), icon: Plus },
    'tickets.search': { label: t('command.ticketsSearch'), icon: Search },
    'sessions.switch': { label: t('switcherTitle'), icon: MessageSquare },
    'layout.toggleLeft': { label: t('command.toggleLeft'), icon: PanelLeft },
    'layout.toggleRight': { label: t('command.toggleRight'), icon: PanelRight },
    'sessions.previous': { label: t('command.previous'), icon: ArrowUp },
    'sessions.next': { label: t('command.next'), icon: ArrowDown },
    'panels.git': { label: t('command.git'), icon: GitBranch },
    'panels.terminal': { label: t('command.terminal'), icon: Terminal },
    'panels.browser': { label: t('command.browser'), icon: Globe },
    'composer.focus': { label: t('command.focus'), icon: TextCursorInput },
    'shortcuts.settings': { label: t('settingsTitle'), icon: Settings2 },
  };
}
