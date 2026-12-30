/**
 * @file 请求编辑器的继承行展示条组件（Headers / Query Params / Cookies 共用），支持开关与一键覆盖。
 * @implementation 从 RequestEditor.tsx 拆分的单一职责复用组件，保持原有类名与无障碍标签等价。
 * @updated 2026-12-29T22:28:00-08:00
 */
import React from 'react';
import { ShieldCheck } from 'lucide-react';
import type { InheritedKeyValueRow } from '../../../shared/inheritance.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

interface InheritedRowsStripProps {
  kind: 'headers' | 'params' | 'cookies';
  items: readonly InheritedKeyValueRow[];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onToggleDisabled: (kind: 'headers' | 'params' | 'cookies', key: string, disable: boolean) => void;
  onOverride: (kind: 'headers' | 'params' | 'cookies', item: InheritedKeyValueRow) => void;
}

export function InheritedRowsStrip({
  kind,
  items,
  ui,
  t,
  onToggleDisabled,
  onOverride,
}: InheritedRowsStripProps): React.ReactElement | null {
  if (items.length === 0) return null;
  return (
    <div className="as-inherited-strip">
      <div className="as-inherited-head">
        <ShieldCheck size={12} aria-hidden="true" />
        <span>
          {t('inheritedRowsHeading')} ({items.length})
        </span>
      </div>
      <div className="as-inherited-list">
        {items.map((item) => (
          <div
            key={`${item.sourceId}-${item.row.key}`}
            className="as-inherited-row"
            data-disabled={item.disabledByEndpoint || item.overriddenByEndpoint}
          >
            <ui.Checkbox
              checked={!item.disabledByEndpoint}
              disabled={item.overriddenByEndpoint}
              aria-label={`Toggle inherited ${item.row.key}`}
              onCheckedChange={(checked) => onToggleDisabled(kind, item.row.key, !checked)}
            />
            <span className="as-inherited-badge">
              {item.sourceKind === 'collection'
                ? t('inheritedFromCollection')
                : t('inheritedFromFolder')}
              : {item.sourceName}
            </span>
            <code className="as-inherited-key">{item.row.key}</code>
            <code className="as-inherited-val">{item.row.value}</code>
            {item.overriddenByEndpoint ? (
              <span className="as-inherited-tag">{t('inheritedOverridden')}</span>
            ) : (
              <button type="button" className="as-icon-btn" onClick={() => onOverride(kind, item)}>
                {t('inheritedOverrideBtn')}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
