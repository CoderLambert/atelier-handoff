/**
 * @file WorkbenchBottomPanel 的主/副标签条子组件。
 * @implementation 封装底部面板槽位标签按钮、图标、角标与 roving tabindex 焦点绑定。
 * @updated 2026-12-26T07:10:00-08:00
 */
import type { KeyboardEvent } from 'react';
import { resolvePluginIcon } from '@/app/plugins/icons';
import type { RegisteredPluginSlotItem } from '@/app/plugins/host-sdk/slot-registry';
import { buildSlotItemKey } from '../workbench-navigation-store';
import {
  bindButtonMapRef,
  encodeWorkbenchDomIdSegment,
  readSlotBadge,
  resolveSlotLabel,
} from './shell-helpers';

export interface BottomTabStripProps {
  readonly items: readonly RegisteredPluginSlotItem[];
  readonly activeKey: string | null;
  readonly secondaryKey?: string | null;
  readonly idPrefix: string;
  readonly tabIdKind: 'bottom-tab' | 'bottom-secondary-tab';
  readonly ariaLabel: string;
  readonly tabRefs: Map<string, HTMLButtonElement>;
  readonly onSelect: (key: string) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

export function BottomTabStrip({
  items,
  activeKey,
  secondaryKey,
  idPrefix,
  tabIdKind,
  ariaLabel,
  tabRefs,
  onSelect,
  onKeyDown,
}: BottomTabStripProps) {
  const encId = encodeWorkbenchDomIdSegment;
  return (
    <div role="tablist" aria-label={ariaLabel} className="wb-bottom-tabs" onKeyDown={onKeyDown}>
      {items.map((item) => {
        const key = buildSlotItemKey(item.pluginId, item.id);
        const selected = key === activeKey;
        const label = resolveSlotLabel(item);
        const Icon = resolvePluginIcon(item.icon ?? 'panel-bottom');
        const badge = readSlotBadge(item);
        return (
          <button
            key={key}
            ref={bindButtonMapRef(tabRefs, key)}
            type="button"
            role="tab"
            id={`${idPrefix}-${tabIdKind}-${encId(key)}`}
            aria-controls={`${idPrefix}-bottom-panel-${encId(key)}`}
            aria-selected={selected}
            data-secondary={secondaryKey && key === secondaryKey ? 'true' : undefined}
            tabIndex={selected ? 0 : -1}
            className="wb-bottom-tab"
            onClick={() => onSelect(key)}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{label}</span>
            {badge ? (
              <span className="wb-bottom-tab-badge" aria-hidden="true">
                {badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
