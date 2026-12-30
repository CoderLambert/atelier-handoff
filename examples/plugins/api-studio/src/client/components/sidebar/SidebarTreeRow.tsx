/**
 * @file 侧栏虚拟树单行渲染组件，支持 collection、folder、endpoint 与 testCase 四种节点类型。
 * @implementation 从 Sidebar.tsx 拆分的单一职责渲染组件，保持原有类名、缩进、ARIA treeitem 语义及快捷操作按钮等价。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  FlaskConical,
  Folder,
  FolderOpen,
  Play,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { SidebarFlatRow } from '../../../shared/sidebar-virtual.js';
import type { HttpMethod } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController } from '../../store.js';
import { HostTooltip } from '../../host-tooltip.js';

interface SidebarTreeRowProps {
  row: SidebarFlatRow;
  rowIndex: number;
  totalRows: number;
  activeEndpointId: string | null;
  activeCaseId: string | null;
  actions: ApiStudioStoreController['actions'];
  t: (key: StudioMessageKey) => string;
  formatShortMethod: (method: HttpMethod) => string;
  onToggleCollection: (colId: string) => void;
  onToggleFolder: (folderId: string) => void;
  onToggleEndpointCases: (endpointId: string) => void;
}

export function SidebarTreeRow({
  row,
  rowIndex,
  totalRows,
  activeEndpointId,
  activeCaseId,
  actions,
  t,
  formatShortMethod,
  onToggleCollection,
  onToggleFolder,
  onToggleEndpointCases,
}: SidebarTreeRowProps): React.ReactElement {
  const indentPx = Math.min(row.depth, 6) * 10;
  const treeItemAria = {
    role: 'treeitem' as const,
    'aria-level': row.depth + 1,
    'aria-setsize': totalRows,
    'aria-posinset': rowIndex + 1,
  };

  if (row.kind === 'collection') {
    const { collection: col, collapsed: colCollapsed, visibleCount } = row;
    return (
      <div className="as-virtual-row" style={{ paddingLeft: indentPx }} {...treeItemAria}>
        <div className="as-tree-row">
          <button
            type="button"
            className="as-tree-toggle"
            aria-expanded={!colCollapsed}
            onClick={() => onToggleCollection(col.id)}
          >
            {colCollapsed ? (
              <ChevronRight size={12} aria-hidden="true" />
            ) : (
              <ChevronDown size={12} aria-hidden="true" />
            )}
            <span className="as-tree-label" style={{ fontWeight: 600 }}>
              {col.name}
            </span>
            <span className="as-tree-count as-tabular">({visibleCount})</span>
          </button>
          <HostTooltip content={t('scopeDefaultsBtn')}>
            <button
              type="button"
              className="as-hover-run"
              aria-label={`${t('scopeDefaultsBtn')} ${col.name}`}
              onClick={() => {
                actions.openScopeDefaultsModal({ kind: 'collection', collectionId: col.id });
              }}
            >
              <SlidersHorizontal size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
          <HostTooltip content={t('exportCollection')}>
            <button
              type="button"
              className="as-hover-run"
              aria-label={`${t('exportCollection')} ${col.name}`}
              onClick={() => {
                actions.openExportCollectionModal(col.id);
              }}
            >
              <Download size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
          <HostTooltip content={t('runnerDatasetBtn')}>
            <button
              type="button"
              className="as-hover-run"
              aria-label={`${t('runnerDatasetBtn')} ${col.name}`}
              onClick={() => {
                actions.openDatasetRunModal({
                  collectionId: col.id,
                  folderId: null,
                  collectionName: col.name,
                });
              }}
            >
              <Database size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
          <HostTooltip content={t('runCollection')}>
            <button
              type="button"
              className="as-hover-run"
              aria-label={`${t('runCollection')} ${col.name}`}
              onClick={() => {
                void actions.runCollectionStream(col.id, null);
              }}
            >
              <Play size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
        </div>
      </div>
    );
  }

  if (row.kind === 'folder') {
    const { collectionId, folder, displayCount, collapsed: fldCollapsed } = row;
    return (
      <div className="as-virtual-row" style={{ paddingLeft: indentPx }} {...treeItemAria}>
        <div className="as-tree-row">
          <button
            type="button"
            className="as-tree-toggle"
            aria-expanded={!fldCollapsed}
            onClick={() => onToggleFolder(folder.id)}
          >
            {fldCollapsed ? (
              <Folder size={12} aria-hidden="true" />
            ) : (
              <FolderOpen size={12} aria-hidden="true" />
            )}
            <span className="as-tree-label">{folder.name}</span>
            <span className="as-tree-count as-tabular">({displayCount})</span>
          </button>
          <HostTooltip content={t('scopeDefaultsBtn')}>
            <button
              type="button"
              className="as-hover-run"
              aria-label={`${t('scopeDefaultsBtn')} ${folder.name}`}
              onClick={() => {
                actions.openScopeDefaultsModal({
                  kind: 'folder',
                  collectionId,
                  folderId: folder.id,
                });
              }}
            >
              <SlidersHorizontal size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
          <HostTooltip content={t('runFolder')}>
            <button
              type="button"
              className="as-hover-run"
              aria-label={`${t('runFolder')} ${folder.name}`}
              onClick={() => {
                void actions.runCollectionStream(collectionId, folder.id);
              }}
            >
              <Play size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
        </div>
      </div>
    );
  }

  if (row.kind === 'endpoint') {
    const { collectionId, endpoint: ep, casesCount, casesExpanded } = row;
    const isDep = Boolean(ep.docMeta?.deprecated);
    return (
      <div className="as-virtual-row" style={{ paddingLeft: indentPx }} {...treeItemAria}>
        <div className="as-tree-ep-row">
          <button
            type="button"
            className="as-tree-row as-tree-item-btn"
            style={{ flex: 1 }}
            data-active={ep.id === activeEndpointId && !activeCaseId}
            data-deprecated={isDep}
            onClick={() => actions.openEndpointTab(collectionId, ep)}
          >
            <span className="as-tree-main">
              <span className="as-method-text" data-method={ep.method} data-deprecated={isDep}>
                {formatShortMethod(ep.method)}
              </span>
              <HostTooltip content={isDep ? `${ep.url} (${t('deprecatedBadge')})` : ep.url}>
                <span className="as-tree-label">{ep.name}</span>
              </HostTooltip>
            </span>
          </button>
          {casesCount > 0 && (
            <HostTooltip content={`${casesCount} cases`}>
              <button
                type="button"
                className="as-case-toggle-pill as-tabular"
                aria-expanded={casesExpanded}
                onClick={() => onToggleEndpointCases(ep.id)}
              >
                <FlaskConical size={10} aria-hidden="true" />
                <span>{casesCount}</span>
              </button>
            </HostTooltip>
          )}
        </div>
      </div>
    );
  }

  const { collectionId, endpoint: ep, testCase: tc } = row;
  return (
    <div className="as-virtual-row" style={{ paddingLeft: indentPx }} {...treeItemAria}>
      <div className="as-tree-case-row">
        <button
          type="button"
          className="as-tree-row as-tree-item-btn as-tree-case-btn"
          data-active={ep.id === activeEndpointId && activeCaseId === tc.id}
          onClick={() => actions.openEndpointCaseTab(collectionId, ep, tc)}
        >
          <FlaskConical size={11} aria-hidden="true" className="as-case-icon" />
          <span className="as-tree-label">{tc.name}</span>
        </button>
        <HostTooltip content={t('caseDeleteAria')}>
          <button
            type="button"
            className="as-hover-run"
            aria-label={`${t('caseDeleteAria')} ${tc.name}`}
            onClick={() => void actions.deleteEndpointCase(collectionId, ep.id, tc.id)}
          >
            <X size={10} aria-hidden="true" />
          </button>
        </HostTooltip>
      </div>
    </div>
  );
}
