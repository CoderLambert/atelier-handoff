/**
 * @file GraphQL Schema Explorer 顶部操作栏与粘贴 Schema 输入区子组件。
 * @implementation 渲染标题统计、远程 Introspection 拉取、响应体载入、粘贴切换、清空与关闭按钮及粘贴 JSON 表单。
 * @updated 2026-12-29T23:33:16-08:00
 */
import React from 'react';
import { BookOpen, FileJson, RefreshCw, Trash2, X } from 'lucide-react';
import type { GraphqlSchemaModel } from '../../../shared/graphql.js';
import { HostTooltip } from '../../host-tooltip.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

interface ExplorerHeaderProps {
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  schema: GraphqlSchemaModel | null;
  introspecting: boolean;
  responseHasSchema: boolean;
  responseBodyText: string | null;
  pasteOpen: boolean;
  pasteText: string;
  onTogglePaste: () => void;
  onPasteTextChange: (value: string) => void;
  onFetchSchema: () => Promise<{ ok: boolean; error?: string }>;
  onLoadSchemaText: (raw: string, sourceLabel?: string) => { ok: boolean; error?: string };
  onParsePastedSchema: () => void;
  onClear: () => void;
  onClose: () => void;
}

export function ExplorerHeader({
  ui,
  t,
  schema,
  introspecting,
  responseHasSchema,
  responseBodyText,
  pasteOpen,
  pasteText,
  onTogglePaste,
  onPasteTextChange,
  onFetchSchema,
  onLoadSchemaText,
  onParsePastedSchema,
  onClear,
  onClose,
}: ExplorerHeaderProps): React.ReactElement {
  return (
    <>
      <div className="as-gql-explorer-header">
        <div className="as-gql-explorer-title">
          <BookOpen size={13} />
          <span>{t('gqlExplorerTitle')}</span>
          {schema && (
            <span className="as-gql-explorer-stats as-tabular">
              {schema.stats.queries} Q · {schema.stats.mutations} M · {schema.stats.totalTypes}{' '}
              {t('gqlExplorerTabTypes')}
            </span>
          )}
        </div>
        <div className="as-gql-explorer-actions">
          <HostTooltip content={t('gqlFetchSchemaTooltip')}>
            <button
              type="button"
              className="as-icon-btn"
              disabled={introspecting}
              onClick={() => void onFetchSchema()}
            >
              <RefreshCw size={11} className={introspecting ? 'as-spin' : undefined} />
              <span>{introspecting ? t('gqlFetchingSchema') : t('gqlFetchSchemaBtn')}</span>
            </button>
          </HostTooltip>
          {responseHasSchema && responseBodyText && (
            <button
              type="button"
              className="as-icon-btn"
              onClick={() => onLoadSchemaText(responseBodyText, 'response')}
            >
              <FileJson size={11} />
              <span>{t('gqlLoadFromResponseBtn')}</span>
            </button>
          )}
          <button type="button" className="as-icon-btn" onClick={onTogglePaste}>
            <span>{t('gqlPasteSchemaBtn')}</span>
          </button>
          {schema && (
            <HostTooltip content={t('gqlClearSchemaBtn')}>
              <button
                type="button"
                className="as-icon-btn"
                aria-label={t('gqlClearSchemaBtn')}
                onClick={onClear}
              >
                <Trash2 size={11} />
              </button>
            </HostTooltip>
          )}
          <HostTooltip content={t('close')}>
            <button type="button" className="as-icon-btn" aria-label={t('close')} onClick={onClose}>
              <X size={12} />
            </button>
          </HostTooltip>
        </div>
      </div>

      {pasteOpen && (
        <div className="as-gql-paste-box">
          <ui.Textarea
            className="as-textarea as-gql-paste-textarea"
            spellCheck={false}
            aria-label={t('gqlPasteSchemaPlaceholder')}
            placeholder={t('gqlPasteSchemaPlaceholder')}
            value={pasteText}
            onChange={(e) => onPasteTextChange(e.target.value)}
          />
          <div className="as-gql-paste-actions">
            <button
              type="button"
              className="as-icon-btn"
              disabled={!pasteText.trim()}
              onClick={onParsePastedSchema}
            >
              <span>{t('gqlParseSchemaBtn')}</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
