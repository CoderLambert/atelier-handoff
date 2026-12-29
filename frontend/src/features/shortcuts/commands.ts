/**
 * @file 定义快捷命令的展示契约。
 * @implementation 用稳定命令标识映射双语标签与图标，覆盖全局快捷导航、面板切换及统一快捷入口。
 * @updated 2026-12-23T04:05:00-08:00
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
  Maximize2,
  Terminal,
  TextCursorInput,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Blocks,
  Code2,
  Copy,
  Crosshair,
  FileSearch,
  FolderTree,
  MessageSquarePlus,
  Replace,
  RotateCcw,
  SaveAll,
  Wand2,
  Wrench,
  WrapText,
  X,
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
    'rail.quickJump': { label: t('command.railQuickJump'), icon: Keyboard },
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
    'terminal.fullscreen': { label: t('command.terminalFullscreen'), icon: Maximize2 },
    'panel.toggleFullscreen': { label: t('command.panelToggleFullscreen'), icon: Maximize2 },
    'panel.close': { label: t('command.panelClose'), icon: X },
    'panels.browser': { label: t('command.browser'), icon: Globe },
    'composer.focus': { label: t('command.focus'), icon: TextCursorInput },
    'shortcuts.settings': { label: t('settingsTitle'), icon: Settings2 },
  };
}

export function useEditorShortcutCommandLabels() {
  const { t } = useUiTranslation('shortcuts');
  return {
    'editor.navigateBack': { label: t('editor.navigateBack'), icon: ArrowLeft },
    'editor.navigateForward': { label: t('editor.navigateForward'), icon: ArrowRight },
    'editor.quickOpen': { label: t('editor.quickOpen'), icon: FileSearch },
    'editor.goToLine': { label: t('editor.goToLine'), icon: TextCursorInput },
    'editor.goToImplementation': { label: t('editor.goToImplementation'), icon: Code2 },
    'editor.goToTypeDefinition': { label: t('editor.goToTypeDefinition'), icon: Code2 },
    'editor.nextDiagnostic': { label: t('editor.nextDiagnostic'), icon: AlertTriangle },
    'editor.prevDiagnostic': { label: t('editor.prevDiagnostic'), icon: AlertTriangle },
    'editor.quickFix': { label: t('editor.quickFix'), icon: Wrench },
    'editor.autoFixAll': { label: t('editor.autoFixAll'), icon: Wand2 },
    'editor.closeTab': { label: t('editor.closeTab'), icon: X },
    'editor.reopenClosedTab': { label: t('editor.reopenClosedTab'), icon: RotateCcw },
    'editor.saveAll': { label: t('editor.saveAll'), icon: SaveAll },
    'editor.focusExplorer': { label: t('editor.focusExplorer'), icon: FolderTree },
    'editor.focusSearch': { label: t('editor.focusSearch'), icon: Search },
    'editor.focusReplace': { label: t('editor.focusReplace'), icon: Replace },
    'editor.focusProblems': { label: t('editor.focusProblems'), icon: AlertTriangle },
    'editor.focusExtensions': { label: t('editor.focusExtensions'), icon: Blocks },
    'editor.addToChat': { label: t('editor.addToChat'), icon: MessageSquarePlus },
    'editor.toggleWordWrap': { label: t('editor.toggleWordWrap'), icon: WrapText },
    'editor.revealInExplorer': { label: t('editor.revealInExplorer'), icon: Crosshair },
    'editor.copyRelativePath': { label: t('editor.copyRelativePath'), icon: Copy },
  } as const;
}
