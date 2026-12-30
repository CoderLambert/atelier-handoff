/**
 * @file 渲染独立数据模型“被引用处（Where-Used）”计数器与跳转弹出面板。
 * @implementation 点击胶囊按钮切换弹出层并刷新引用列表，点击条目跳转到对应接口或数据模型标签页。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React from 'react';
import { Link2 } from 'lucide-react';
import type { SchemaUsageRef } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';

interface SchemaUsagePopoverProps {
  usages: SchemaUsageRef[];
  open: boolean;
  wrapRef: React.RefObject<HTMLDivElement | null>;
  onToggle: () => void;
  onSelectUsage: (usage: SchemaUsageRef) => void;
  t: (key: StudioMessageKey) => string;
}

export function SchemaUsagePopover({
  usages,
  open,
  wrapRef,
  onToggle,
  onSelectUsage,
  t,
}: SchemaUsagePopoverProps): React.ReactElement {
  return (
    <div className="as-schema-usage-anchor" ref={wrapRef}>
      <button
        type="button"
        className="as-schema-usage-pill"
        aria-expanded={open}
        onClick={onToggle}
      >
        <Link2 size={12} aria-hidden="true" />
        <span>
          {t('schemaUsagesLabel')} ({usages.length})
        </span>
      </button>
      {open && (
        <div className="as-schema-usage-popover" role="dialog" aria-label={t('schemaUsagesLabel')}>
          {usages.length === 0 ? (
            <div className="as-muted-note" style={{ padding: '8px 10px', fontSize: 12 }}>
              {t('schemaNoUsages')}
            </div>
          ) : (
            usages.map((u) => (
              <button
                key={`${u.kind}-${u.id}`}
                type="button"
                className="as-schema-usage-item"
                onClick={() => onSelectUsage(u)}
              >
                <span className="as-schema-usage-badge font-mono">
                  {u.kind === 'endpoint' ? (u.method ?? 'API') : 'MODEL'}
                </span>
                <span className="as-schema-usage-name">{u.name}</span>
                {u.location && <span className="as-schema-usage-loc">{u.location}</span>}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
