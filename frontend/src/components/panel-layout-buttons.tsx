/**
 * @file 提供右侧工具共用的布局按钮。
 * @implementation 以同样的顺序、图标和尺寸呈现全屏、还原和收起，业务按钮由工具自己提供。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useSyncExternalStore } from 'react';
import { Maximize2, Minimize2, PanelRightClose } from 'lucide-react';
import { Button } from '@components/ui/button';
import { formatShortcutBinding, getShortcutBinding } from '@shared/shortcuts';
import {
  getRuntimeShortcutPreferences,
  shortcutPlatform,
  subscribeRuntimeShortcutPreferences,
} from '@features/shortcuts';
import type { PanelLayoutActions } from '@/panel-sdk';
import { AppTooltip } from '@components/ui/tooltip';

function formatTooltip(label: string, shortcut: string | null): string {
  return shortcut ? `${label} (${shortcut})` : label;
}

export function PanelLayoutButtons({
  layout,
  expandLabel,
  dockLabel,
  collapseLabel,
  collapseDisabled,
}: {
  layout: PanelLayoutActions;
  expandLabel: string;
  dockLabel: string;
  collapseLabel: string;
  collapseDisabled?: boolean;
}) {
  const shortcutPrefs = useSyncExternalStore(
    subscribeRuntimeShortcutPreferences,
    getRuntimeShortcutPreferences,
    getRuntimeShortcutPreferences,
  );
  const platform = shortcutPlatform();
  const expandBinding = shortcutPrefs.enabled
    ? getShortcutBinding(shortcutPrefs, 'panel.toggleFullscreen')
    : null;
  const closeBinding = shortcutPrefs.enabled
    ? getShortcutBinding(shortcutPrefs, 'panel.close')
    : null;
  const expandShortcut = expandBinding ? formatShortcutBinding(expandBinding, platform) : null;
  const closeShortcut = closeBinding ? formatShortcutBinding(closeBinding, platform) : null;
  const toggleLabel = layout.expanded ? dockLabel : expandLabel;
  return (
    <span className="workspace-tool-actions">
      {layout.expandable && (
        <AppTooltip content={formatTooltip(toggleLabel, expandShortcut)}>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={toggleLabel}
            onClick={layout.onRequestExpand}
          >
            {layout.expanded ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
          </Button>
        </AppTooltip>
      )}
      <AppTooltip content={formatTooltip(collapseLabel, closeShortcut)}>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={collapseLabel}
          disabled={collapseDisabled}
          onClick={layout.onRequestHide}
        >
          <PanelRightClose aria-hidden="true" />
        </Button>
      </AppTooltip>
    </span>
  );
}
