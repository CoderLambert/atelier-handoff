/**
 * @file 终端全屏模式顶部悬浮退出条。
 * @implementation 展示当前终端标题、快捷键提示与退出全屏按钮，复用 Button 原语与语义样式。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { Minimize2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export interface TerminalFullscreenBarProps {
  readonly title: string;
  readonly shortcutLabel: string | null;
  readonly onExit: () => void;
}

export function TerminalFullscreenBar({
  title,
  shortcutLabel,
  onExit,
}: TerminalFullscreenBarProps) {
  const { t } = useUiTranslation('terminal');
  const exitLabel = shortcutLabel
    ? t('fullscreenExit', { shortcut: shortcutLabel })
    : t('fullscreenExitNoShortcut');

  return (
    <div className="terminal-fullscreen-bar-wrap">
      <div className="terminal-fullscreen-bar">
        <span className="truncate font-mono text-xs font-medium text-foreground">{title}</span>
        {shortcutLabel && <kbd className="terminal-kbd hidden sm:inline-flex">{shortcutLabel}</kbd>}
        <AppTooltip content={exitLabel}>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            aria-label={exitLabel}
            onClick={onExit}
          >
            <Minimize2 className="size-3" aria-hidden="true" />
            <span>{t('fullscreenExitShort')}</span>
          </Button>
        </AppTooltip>
      </div>
    </div>
  );
}
