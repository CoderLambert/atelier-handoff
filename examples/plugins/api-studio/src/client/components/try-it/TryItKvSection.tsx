/**
 * @file examples/plugins/api-studio/src/client/components/try-it/TryItKvSection.tsx
 * @implementation 渲染 Try-It-Out 抽屉的通用紧凑键值行编辑区块（用于 Query 参数、Header 与 Cookie）。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

export interface TryItKvRow {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

interface TryItKvSectionProps {
  title: string;
  addLabel: string;
  keyPlaceholder: string;
  rows: TryItKvRow[];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onAdd: () => void;
  onToggleRow: (id: string, enabled: boolean) => void;
  onChangeKey: (id: string, key: string) => void;
  onChangeValue: (id: string, value: string) => void;
  onRemoveRow: (id: string) => void;
}

export function TryItKvSection({
  title,
  addLabel,
  keyPlaceholder,
  rows,
  ui,
  t,
  onAdd,
  onToggleRow,
  onChangeKey,
  onChangeValue,
  onRemoveRow,
}: TryItKvSectionProps): React.ReactElement {
  const { Input } = ui;

  return (
    <div className="as-tryit-section">
      <div className="as-tryit-sec-head">
        <span>{title}</span>
        <button type="button" className="as-tryit-link-btn" onClick={onAdd}>
          <Plus size={11} aria-hidden="true" />
          <span>{addLabel}</span>
        </button>
      </div>
      {rows.map((row) => (
        <div key={row.id} className="as-tryit-kv-row">
          <input
            type="checkbox"
            checked={row.enabled}
            aria-label={`${t('tryItEnableRow')} ${row.key || ''}`.trim()}
            onChange={(e) => onToggleRow(row.id, e.target.checked)}
          />
          <Input
            value={row.key}
            placeholder={keyPlaceholder}
            className="h-7 flex-1 font-mono text-xs"
            onChange={(e) => onChangeKey(row.id, e.target.value)}
          />
          <Input
            value={row.value}
            placeholder={t('tryItValuePlaceholder')}
            className="h-7 flex-1 font-mono text-xs"
            onChange={(e) => onChangeValue(row.id, e.target.value)}
          />
          <button
            type="button"
            className="as-tryit-del-btn"
            aria-label={t('tryItRemoveRow')}
            onClick={() => onRemoveRow(row.id)}
          >
            <Trash2 size={11} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
