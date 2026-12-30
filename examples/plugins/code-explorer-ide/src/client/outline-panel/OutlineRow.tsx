/**
 * @file OutlinePanel 的单个大纲符号树行组件。
 * @implementation 从 OutlinePanel.tsx 拆分符号行渲染，包含层级引导线、折叠箭头、语义色徽章与 Tooltip。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type { MouseEvent as ReactMouseEvent } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { HostTooltip } from '../host-ui-registry';
import type { PluginMessageKey } from '../i18n';
import {
  BASE_PADDING_PX,
  INDENT_STEP_PX,
  type OutlineSymbol,
  type VisibleOutlineRow,
} from '../outline-utils';
import { KIND_BADGE } from './constants';

export interface OutlineRowProps {
  readonly row: VisibleOutlineRow;
  readonly index: number;
  readonly isActive: boolean;
  readonly hasAnyChildren: boolean;
  readonly onHover: (index: number) => void;
  readonly onSelect: (index: number, symbol: OutlineSymbol) => void;
  readonly onChevronClick: (event: ReactMouseEvent<HTMLSpanElement>, nodeId: string) => void;
  readonly onToggleNodeCollapsed: (nodeId: string) => void;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function OutlineRow({
  row,
  index,
  isActive,
  hasAnyChildren,
  onHover,
  onSelect,
  onChevronClick,
  onToggleNodeCollapsed,
  t,
}: OutlineRowProps) {
  const { symbol: sym } = row;
  const badge = KIND_BADGE[sym.kind];
  const paddingLeft = BASE_PADDING_PX + row.depth * INDENT_STEP_PX;

  return (
    <HostTooltip content={t('outline.symbolTitle', { name: sym.name, line: sym.line })}>
      <button
        id={`ce-outline-opt-${index}`}
        type="button"
        role="option"
        aria-selected={isActive}
        data-active={isActive ? 'true' : undefined}
        data-depth={row.depth}
        data-structural={row.isStructural ? 'true' : 'false'}
        data-unknown={row.isUnknown ? 'true' : undefined}
        className="ce-outline-item"
        style={{ paddingLeft: `${paddingLeft}px` }}
        onMouseEnter={() => onHover(index)}
        onClick={() => onSelect(index, sym)}
      >
        {row.depth > 0 &&
          Array.from({ length: row.depth }, (_, level) => (
            <span
              key={level}
              className="ce-outline-guide"
              style={{
                left: `${BASE_PADDING_PX + level * INDENT_STEP_PX + 6}px`,
              }}
              aria-hidden="true"
            />
          ))}

        {row.hasChildren ? (
          <span
            role="button"
            tabIndex={-1}
            className="ce-outline-chevron"
            aria-label={t('outline.toggleNode', { name: sym.name })}
            onClick={(e) => onChevronClick(e, row.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onToggleNodeCollapsed(row.id);
              }
            }}
          >
            {row.isExpanded ? (
              <ChevronDown size={11} aria-hidden="true" />
            ) : (
              <ChevronRight size={11} aria-hidden="true" />
            )}
          </span>
        ) : (
          hasAnyChildren && <span className="ce-outline-chevron-spacer" aria-hidden="true" />
        )}

        <span className={`ce-outline-kind ${badge.cls}`} aria-hidden="true">
          {badge.label}
        </span>
        <span className="ce-outline-name">{sym.name}</span>
        <span className="ce-outline-line">{sym.line}</span>
      </button>
    </HostTooltip>
  );
}
