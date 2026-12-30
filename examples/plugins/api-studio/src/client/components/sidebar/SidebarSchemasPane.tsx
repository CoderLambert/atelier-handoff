/**
 * @file 渲染 API Studio 侧边栏数据模型（Schemas）分组列表与虚拟滚动视图。
 * @implementation 支持按目录分组、关键词过滤、大数据量虚拟窗口渲染以及快速新建/复制/删除模型。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import { Copy, Folder, Plus, Trash2 } from 'lucide-react';
import { SIDEBAR_ROW_HEIGHT, computeVirtualWindow } from '../../../shared/sidebar-virtual.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../../store.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

export interface SidebarSchemasPaneProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  targetCollectionId: string | null;
  debouncedSearch: string;
  scrollTop: number;
  viewportHeight: number;
  onStartNewSchema: () => void;
}

export function SidebarSchemasPane({
  store,
  actions,
  ui,
  t,
  targetCollectionId,
  debouncedSearch,
  scrollTop,
  viewportHeight,
  onStartNewSchema,
}: SidebarSchemasPaneProps): React.ReactElement {
  const { Button } = ui;
  const colId = targetCollectionId ?? '';
  const allModels = colId ? (store.schemasByCollection?.[colId] ?? []) : [];
  const q = debouncedSearch.trim().toLowerCase();
  const filtered = q
    ? allModels.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          (m.folderPath ?? '').toLowerCase().includes(q) ||
          (m.description ?? '').toLowerCase().includes(q),
      )
    : allModels;

  if (!colId || filtered.length === 0) {
    return (
      <div className="as-sidebar-empty">
        <p className="as-sidebar-empty-text">
          {q ? t('noMatchingEndpoints') : t('schemaEmptyTitle')}
        </p>
        {!q && (
          <>
            <p className="as-muted-note" style={{ fontSize: 11.5, margin: '0 0 8px' }}>
              {t('schemaEmptyHint')}
            </p>
            {colId && (
              <Button type="button" variant="outline" size="xs" onClick={() => onStartNewSchema()}>
                <Plus size={11} aria-hidden="true" />
                <span>{t('createNewSchemaMenu')}</span>
              </Button>
            )}
          </>
        )}
      </div>
    );
  }

  type SchemaRow =
    | { kind: 'group'; key: string; label: string; count: number }
    | { kind: 'model'; key: string; model: (typeof filtered)[number] };
  const rows: SchemaRow[] = [];
  const grouped = new Map<string, typeof filtered>();
  for (const m of filtered) {
    const g = m.folderPath?.trim() || '';
    const arr = grouped.get(g) ?? [];
    arr.push(m);
    grouped.set(g, arr);
  }
  const sortedGroups = [...grouped.keys()].sort((a, b) => {
    if (!a) return 1;
    if (!b) return -1;
    return a.localeCompare(b);
  });
  for (const g of sortedGroups) {
    const items = grouped.get(g) ?? [];
    if (g) {
      rows.push({ kind: 'group', key: `sg-${g}`, label: g, count: items.length });
    }
    for (const m of items) {
      rows.push({ kind: 'model', key: `sm-${m.id}`, model: m });
    }
  }

  const useVirtual = rows.length >= 120;
  const win = useVirtual
    ? computeVirtualWindow({
        totalCount: rows.length,
        scrollTop,
        viewportHeight,
        rowHeight: SIDEBAR_ROW_HEIGHT,
        overscan: 10,
      })
    : {
        startIndex: 0,
        endIndex: rows.length,
        offsetY: 0,
        totalHeight: rows.length * SIDEBAR_ROW_HEIGHT,
        virtualized: false,
      };
  const visibleRows = rows.slice(win.startIndex, win.endIndex);

  const shortTypeLabel = (rt: string): string => {
    switch (rt) {
      case 'object':
        return 'OBJ';
      case 'array':
        return 'ARR';
      case 'string':
        return 'STR';
      case 'integer':
        return 'INT';
      case 'number':
        return 'NUM';
      case 'boolean':
        return 'BOOL';
      case 'enum':
        return 'ENUM';
      case '$ref':
        return 'REF';
      default:
        return rt.slice(0, 4).toUpperCase();
    }
  };

  const renderSchemaRow = (row: SchemaRow) => {
    if (row.kind === 'group') {
      return (
        <div key={row.key} className="as-schema-group-row" style={{ height: SIDEBAR_ROW_HEIGHT }}>
          <Folder size={12} aria-hidden="true" style={{ opacity: 0.7 }} />
          <span className="as-tree-label">{row.label}</span>
          <span className="as-tree-count as-tabular">{row.count}</span>
        </div>
      );
    }
    const m = row.model;
    const isSelected = store.activeSchemaTabId === `schema-tab-${m.id}`;
    return (
      <div
        key={row.key}
        className="as-tree-row as-schema-row"
        data-active={isSelected}
        style={useVirtual ? { height: SIDEBAR_ROW_HEIGHT } : undefined}
      >
        <HostTooltip content={m.description ? `${m.name} — ${m.description}` : m.name}>
          <button
            type="button"
            className="as-tree-ep-btn"
            onClick={() => void actions.openSchemaTab(colId, m.id)}
          >
            <span className="as-schema-type-pill font-mono" data-type={m.rootType}>
              {shortTypeLabel(m.rootType)}
            </span>
            <span className="as-tree-label font-mono">{m.name}</span>
          </button>
        </HostTooltip>
        <div className="as-schema-row-actions">
          <HostTooltip content={t('schemaDuplicateBtn')}>
            <button
              type="button"
              className="as-icon-btn"
              aria-label={t('schemaDuplicateBtn')}
              onClick={(ev) => {
                ev.stopPropagation();
                void actions.duplicateSchema(colId, m.id);
              }}
            >
              <Copy size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
          <HostTooltip content={t('delete')}>
            <button
              type="button"
              className="as-icon-btn"
              aria-label={t('delete')}
              onClick={(ev) => {
                ev.stopPropagation();
                void actions.deleteSchema(colId, m.id);
              }}
            >
              <Trash2 size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
        </div>
      </div>
    );
  };

  if (useVirtual) {
    return (
      <div style={{ position: 'relative', height: win.totalHeight }} role="tree">
        <div style={{ transform: `translateY(${win.offsetY}px)` }}>
          {visibleRows.map(renderSchemaRow)}
        </div>
      </div>
    );
  }
  return (
    <div className="as-schema-list" role="tree">
      {visibleRows.map(renderSchemaRow)}
    </div>
  );
}
