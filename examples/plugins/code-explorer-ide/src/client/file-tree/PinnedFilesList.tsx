/**
 * @file examples/plugins/code-explorer-ide/src/client/file-tree/PinnedFilesList.tsx
 * @implementation 渲染 Code Explorer 侧边栏「已置顶」文件列表（含 Git 状态、AI 触达标记与诊断角标）。
 * @updated 2026-12-29T22:45:00-08:00
 */

import { FileCode2, X } from 'lucide-react';
import {
  type AiTouchedFileEntry,
  basename,
  fileAccentClass,
  type CodeExplorerActions,
  type GitStatusFile,
} from '../types';
import { usePluginI18n } from '../i18n';
import { getParentDir } from '../file-tree-navigation';
import { prefetchOnPrimaryPointerDown } from './prefetch-pointer';
import { HostTooltip } from '../host-ui-registry';

export interface PinnedFilesListProps {
  readonly filteredPinned: readonly string[];
  readonly aiTouchedFiles: readonly AiTouchedFileEntry[];
  readonly needle: string;
  readonly activeFilePath: string | null;
  readonly setFilter: (next: string) => void;
  readonly projectId: string | null;
  readonly actions: CodeExplorerActions;
  readonly gitMap: ReadonlyMap<string, GitStatusFile>;
  readonly onTogglePin: (filePath: string) => void;
}

export function PinnedFilesList({
  filteredPinned,
  aiTouchedFiles,
  needle,
  activeFilePath,
  setFilter,
  projectId,
  actions,
  gitMap: _gitMap,
  onTogglePin,
}: PinnedFilesListProps) {
  const { t } = usePluginI18n();
  const togglePin = (filePath: string) => onTogglePin(filePath);

  return (
    <div className="ce-list">
      {aiTouchedFiles.length > 0 && (
        <div className="ce-ai-group">
          <div className="ce-section-header ce-section-header--compact">
            <span className="ce-section-title">{t('explorer.aiModifiedHeader')}</span>
            <HostTooltip content={t('explorer.clearAiTouched')}>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                aria-label={t('explorer.clearAiTouched')}
                onClick={() => void actions.clearAiTouchedFiles(projectId)}
              >
                <X size={11} aria-hidden="true" />
              </button>
            </HostTooltip>
          </div>
          {aiTouchedFiles.map((entry) => {
            const base = basename(entry.path);
            const dir = getParentDir(entry.path);
            return (
              <div
                key={entry.path}
                className="ce-tree-row"
                data-active={activeFilePath === entry.path || undefined}
              >
                <HostTooltip content={entry.path}>
                  <button
                    type="button"
                    className="ce-tree-row-main"
                    style={{ paddingLeft: '10px' }}
                    onPointerDown={(e) =>
                      prefetchOnPrimaryPointerDown(e, entry.path, projectId, actions)
                    }
                    onClick={() =>
                      actions.openFileSurface(entry.path, undefined, undefined, projectId)
                    }
                  >
                    <FileCode2
                      size={14}
                      className={`ce-file-icon ${fileAccentClass(base)}`}
                      aria-hidden="true"
                    />
                    <span className="ce-row-label">{base}</span>
                    {dir && <span className="ce-pinned-dir">{dir}</span>}
                    <span className="ce-ai-badge">{t('explorer.aiBadge')}</span>
                  </button>
                </HostTooltip>
              </div>
            );
          })}
        </div>
      )}
      {filteredPinned.length === 0 ? (
        <div className="ce-empty">
          <span>{needle ? t('explorer.noPinnedFilter') : t('explorer.noPinned')}</span>
          {needle && (
            <button type="button" className="ce-btn ce-empty-reset" onClick={() => setFilter('')}>
              {t('explorer.clearFilter')}
            </button>
          )}
        </div>
      ) : (
        filteredPinned.map((filePath) => {
          const base = basename(filePath);
          const dir = getParentDir(filePath);
          return (
            <div
              key={filePath}
              className="ce-tree-row"
              data-active={activeFilePath === filePath || undefined}
            >
              <HostTooltip content={filePath}>
                <button
                  type="button"
                  className="ce-tree-row-main"
                  style={{ paddingLeft: '10px' }}
                  onPointerDown={(e) =>
                    prefetchOnPrimaryPointerDown(e, filePath, projectId, actions)
                  }
                  onClick={() => actions.openFileSurface(filePath, undefined, undefined, projectId)}
                >
                  <FileCode2
                    size={14}
                    className={`ce-file-icon ${fileAccentClass(base)}`}
                    aria-hidden="true"
                  />
                  <span className="ce-row-label">{base}</span>
                  {dir && <span className="ce-pinned-dir">{dir}</span>}
                </button>
              </HostTooltip>
              <span className="ce-row-actions">
                <HostTooltip content="Unpin">
                  <button
                    type="button"
                    className="ce-icon-btn ce-icon-btn--sm"
                    aria-label={`Unpin ${base}`}
                    onClick={() => togglePin(filePath)}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </HostTooltip>
              </span>
            </div>
          );
        })
      )}
    </div>
  );
}
