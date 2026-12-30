/**
 * @file examples/plugins/code-explorer-ide/src/client/file-tree/FolderRowActions.tsx
 * @implementation 渲染文件树目录行的悬停快捷操作按钮组（展开全部子文件夹、折叠子文件夹、新建文件、重命名）。
 * @updated 2026-12-29T22:45:00-08:00
 */

import { ChevronsDownUp, ChevronsUpDown, FilePlus2, Pencil } from 'lucide-react';
import type { PluginMessageKey } from '../i18n';
import { HostTooltip } from '../host-ui-registry';

export interface FolderRowActionsProps {
  readonly path: string;
  readonly name: string;
  readonly expandingAll: boolean;
  readonly onExpandSubfolders: (dirPath: string) => void | Promise<void>;
  readonly onCollapseSubfolders: (dirPath: string) => void;
  readonly onCreateFile: (parentDir: string) => void | Promise<void>;
  readonly onRename: (targetPath: string) => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function FolderRowActions({
  path,
  name,
  expandingAll,
  onExpandSubfolders,
  onCollapseSubfolders,
  onCreateFile,
  onRename,
  t,
}: FolderRowActionsProps) {
  const expandLabel = t('explorer.rowExpandSubfolders', { name });
  const collapseLabel = t('explorer.rowCollapseSubfolders', { name });
  return (
    <span className="ce-row-actions">
      <HostTooltip content={expandLabel}>
        <button
          type="button"
          className="ce-icon-btn ce-icon-btn--sm"
          aria-label={expandLabel}
          aria-busy={expandingAll || undefined}
          disabled={expandingAll}
          onClick={(e) => {
            e.stopPropagation();
            void onExpandSubfolders(path);
          }}
        >
          <ChevronsUpDown size={11} aria-hidden="true" />
        </button>
      </HostTooltip>
      <HostTooltip content={collapseLabel}>
        <button
          type="button"
          className="ce-icon-btn ce-icon-btn--sm"
          aria-label={collapseLabel}
          onClick={(e) => {
            e.stopPropagation();
            onCollapseSubfolders(path);
          }}
        >
          <ChevronsDownUp size={11} aria-hidden="true" />
        </button>
      </HostTooltip>
      <HostTooltip content={`New file in ${name}`}>
        <button
          type="button"
          className="ce-icon-btn ce-icon-btn--sm"
          aria-label={`New file in ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            void onCreateFile(path);
          }}
        >
          <FilePlus2 size={11} aria-hidden="true" />
        </button>
      </HostTooltip>
      <HostTooltip content={`Rename ${name}`}>
        <button
          type="button"
          className="ce-icon-btn ce-icon-btn--sm"
          aria-label={`Rename ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRename(path);
          }}
        >
          <Pencil size={11} aria-hidden="true" />
        </button>
      </HostTooltip>
    </span>
  );
}
