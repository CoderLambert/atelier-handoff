/**
 * @file 扩展侧栏顶部标题栏与快捷操作区（代码片段工作台、自定义 LSP 与刷新按钮）。
 * @implementation 从 ExtensionsSidebar 拆出顶部操作栏，复用宿主 HostTooltip 原语并遵守单文件行数棘轮上限。
 * @updated 2026-12-30T18:50:00+08:00
 */
import type { PluginMessageKey } from '../i18n';
import { HostTooltip } from '../host-ui-registry';

export interface ExtensionsHeaderProps {
  readonly enabledCount: number;
  readonly totalCount: number;
  readonly canOpenSnippetStudio: boolean;
  readonly canAddCustomLsp: boolean;
  readonly onOpenSnippetStudio: () => void;
  readonly onAddCustomLsp: () => void;
  readonly onRefresh: () => void;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function ExtensionsHeader({
  enabledCount,
  totalCount,
  canOpenSnippetStudio,
  canAddCustomLsp,
  onOpenSnippetStudio,
  onAddCustomLsp,
  onRefresh,
  t,
}: ExtensionsHeaderProps) {
  return (
    <div className="ce-ext-header">
      <div className="ce-ext-title-row">
        <span className="ce-ext-title">{t('extensions.title')}</span>
        <span className="ce-ext-count">
          {t('extensions.enabledCount', { enabled: enabledCount, total: totalCount })}
        </span>
      </div>
      <div className="ce-ext-header-actions">
        {canOpenSnippetStudio && (
          <HostTooltip content={t('extensions.openSnippetStudio')}>
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-add-btn"
              aria-label={t('extensions.openSnippetStudio')}
              onClick={onOpenSnippetStudio}
            >
              {t('extensions.snippetsBtn')}
            </button>
          </HostTooltip>
        )}
        {canAddCustomLsp && (
          <HostTooltip content={t('extensions.addCustomLsp')}>
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-add-btn"
              onClick={onAddCustomLsp}
            >
              + LSP
            </button>
          </HostTooltip>
        )}
        <HostTooltip content={t('extensions.refresh')}>
          <button
            type="button"
            className="ce-icon-btn"
            aria-label={t('extensions.refresh')}
            onClick={onRefresh}
          >
            ↻
          </button>
        </HostTooltip>
      </div>
    </div>
  );
}
