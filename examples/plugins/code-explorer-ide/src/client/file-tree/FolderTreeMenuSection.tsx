/**
 * @file examples/plugins/code-explorer-ide/src/client/file-tree/FolderTreeMenuSection.tsx
 * @implementation 渲染文件树右键菜单中的目录展开/折叠/刷新操作区块，供根目录与子目录菜单复用。
 * @updated 2026-12-27
 */

import { ChevronsDownUp, ChevronsUpDown, RefreshCw } from 'lucide-react';
import type { PluginMessageKey } from '../i18n';

export interface FolderTreeMenuSectionProps {
  readonly dirPath: string;
  readonly expandingAll: boolean;
  readonly onExpandSubfolders: (dirPath: string) => void | Promise<void>;
  readonly onCollapseSubfolders: (dirPath: string) => void;
  readonly onRefreshFolder: (dirPath: string) => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function FolderTreeMenuSection({
  dirPath,
  expandingAll,
  onExpandSubfolders,
  onCollapseSubfolders,
  onRefreshFolder,
  t,
}: FolderTreeMenuSectionProps) {
  return (
    <>
      <div className="ce-context-sep" role="separator" />
      <button
        type="button"
        role="menuitem"
        className="ce-context-item"
        aria-busy={expandingAll || undefined}
        disabled={expandingAll}
        onClick={() => void onExpandSubfolders(dirPath)}
      >
        <ChevronsUpDown size={13} aria-hidden="true" />
        <span>{t('explorer.menuExpandSubfolders')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="ce-context-item"
        onClick={() => onCollapseSubfolders(dirPath)}
      >
        <ChevronsDownUp size={13} aria-hidden="true" />
        <span>{t('explorer.menuCollapseSubfolders')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="ce-context-item"
        onClick={() => onRefreshFolder(dirPath)}
      >
        <RefreshCw size={13} aria-hidden="true" />
        <span>{t('explorer.menuRefreshFolder')}</span>
      </button>
    </>
  );
}
