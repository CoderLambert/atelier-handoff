/**
 * @file 提供 MCP 市场条目的实时详情预览与导入面板。
 * @implementation 通过公开预览接口实时解析官方 Registry 或 GitHub MCP 配置，展示传输方式、鉴权提示与所需环境变量，支持重试、导入与一键测试。
 * @updated 2026-12-09T01:31:00-06:00
 */
import { ArrowLeft, Check, Plug, RefreshCw, Wrench } from 'lucide-react';
import { useState, type RefObject } from 'react';
import type { Extension } from '@shared/types';
import type { McpCuratedItem } from '@shared/extensions/mcp-catalog';
import { Badge } from '@components/ui/badge';
import { useUiTranslation } from '@/i18n';
import { usePublicExtensionPreview } from '@/use-query/extensions/use-public-extension-preview';
import { useImportPublicExtension } from '@/use-query/extensions/use-import-public-extension';
import {
  extensionDetail,
  messageOf,
  useScopedExtensions,
  type ExtensionScope,
  type PublicEntry,
} from '../api';
import { ActionButton, ErrorMessage } from '../components';
import {
  curatedSummary,
  formatMcpTransportSpec,
  mcpAuthHintKeys,
  mcpCategoryLabelKeys,
  mcpTransportHintKeys,
} from './market-model';

export type McpMarketSelection =
  | { kind: 'curated'; item: McpCuratedItem }
  | { kind: 'entry'; entry: PublicEntry; source: string };

export function McpMarketDetail({
  scope,
  selection,
  detailId,
  detailHeading,
  detailScroll,
  onBack,
  onSaved,
  onOpenAndTest,
}: {
  scope: ExtensionScope;
  selection: McpMarketSelection;
  detailId: string;
  detailHeading: RefObject<HTMLHeadingElement | null>;
  detailScroll: RefObject<HTMLDivElement | null>;
  onBack: () => void;
  onSaved: (message: string) => void;
  onOpenAndTest?: (item: Extension) => void;
}) {
  const { t, locale } = useUiTranslation('extensions');
  const [error, setError] = useState('');
  const [importedItems, setImportedItems] = useState<Record<string, Extension>>({});
  const install = useImportPublicExtension(scope);
  const extensions = useScopedExtensions(scope);
  const previewSource = selection.kind === 'curated' ? selection.item.source : selection.source;
  const needsLivePreview =
    selection.kind === 'curated' || (!selection.entry.revision && !selection.entry.issue);
  const preview = usePublicExtensionPreview(scope, {
    source: needsLivePreview ? previewSource : '',
    kind: 'mcp',
  });
  const resolvedEntries = needsLivePreview ? (preview.data ?? []) : [selection.entry];
  const primaryEntry =
    selection.kind === 'entry'
      ? (resolvedEntries.find((candidate) => candidate.key === selection.entry.key) ??
        resolvedEntries[0])
      : resolvedEntries[0];

  function findInstalled(entry: PublicEntry | undefined) {
    if (!entry) return undefined;
    if (importedItems[entry.key]) return importedItems[entry.key];
    return extensions.data?.find(
      (item) =>
        item.kind === 'mcp' &&
        (item.origin?.key === entry.key ||
          (item.origin?.location === entry.location && item.name === entry.name)),
    );
  }

  async function importEntry(entry: PublicEntry) {
    if (!entry.revision || entry.issue || install.isPending) return;
    setError('');
    try {
      const result = await install.mutateAsync({
        kind: 'mcp',
        source: entry.location,
        key: entry.key,
        revision: entry.revision,
      });
      setImportedItems((current) => ({ ...current, [entry.key]: result.item }));
      onSaved(t('mcpMarket.importedNotice', { name: result.item.name }));
    } catch (cause) {
      setError(messageOf(cause, scope.type));
    }
  }

  const title = selection.kind === 'curated' ? selection.item.title : selection.entry.name;
  const subtitle =
    selection.kind === 'curated'
      ? `${selection.item.publisher} · ${selection.item.id}`
      : selection.entry.key;
  const description =
    selection.kind === 'curated'
      ? curatedSummary(selection.item, locale)
      : selection.entry.description || t('common.noSummary');
  const primaryInstalled = findInstalled(primaryEntry);
  const multiEntries = resolvedEntries.length > 1;
  const showOauthHint = selection.kind === 'curated' && selection.item.authHint === 'oauth';

  return (
    <section id={detailId} className="skillhub-detail" aria-label={t('mcpMarket.previewLabel')}>
      <div className="skillhub-detail-header">
        <ActionButton className="skillhub-back" disabled={install.isPending} onClick={onBack}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          {t('market.back')}
        </ActionButton>
        <h3 ref={detailHeading} tabIndex={-1}>
          {title}
        </h3>
        <p>{subtitle}</p>
        {selection.kind === 'curated' ? (
          <div className="mcp-market-badges">
            <Badge variant="secondary">{t(mcpCategoryLabelKeys[selection.item.category])}</Badge>
            {selection.item.official ? (
              <Badge variant="outline">{t('mcpMarket.officialBadge')}</Badge>
            ) : null}
            <Badge variant="outline">{t(mcpTransportHintKeys[selection.item.transportHint])}</Badge>
            <Badge variant="outline">{t(mcpAuthHintKeys[selection.item.authHint])}</Badge>
          </div>
        ) : null}
      </div>
      <div ref={detailScroll} className="skillhub-detail-scroll">
        <p className="skillhub-detail-description">{description}</p>
        {showOauthHint ? <p className="mcp-market-oauth-note">{t('mcpMarket.oauthHint')}</p> : null}
        {preview.isFetching ? <p role="status">{t('mcpMarket.loading')}</p> : null}
        {preview.error ? (
          <div className="mcp-market-retry-row">
            <ErrorMessage error={messageOf(preview.error, scope.type)} />
            <ActionButton
              size="sm"
              disabled={preview.isFetching}
              onClick={() => void preview.refetch()}
            >
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
              {t('mcpMarket.retry')}
            </ActionButton>
          </div>
        ) : null}
        {multiEntries && error ? <ErrorMessage error={error} /> : null}
        {!preview.isFetching && !preview.isError && resolvedEntries.length === 0 ? (
          <p className="ext-compatibility">{t('mcpMarket.notFoundInRegistry')}</p>
        ) : null}
        {resolvedEntries.map((entry) => {
          const spec = entry.transport ? formatMcpTransportSpec(entry.transport) : undefined;
          const entryInstalled = findInstalled(entry);
          return (
            <div key={`${entry.location}:${entry.key}`} className="mcp-market-spec">
              <div className="mcp-market-spec-head">
                <span className="mcp-market-spec-title">
                  <Plug aria-hidden="true" />
                  <strong>{entry.name}</strong>
                </span>
                {spec ? (
                  <Badge variant="secondary">
                    {t(
                      spec.mode === 'http' ? 'mcpMarket.transportHttp' : 'mcpMarket.transportStdio',
                    )}
                  </Badge>
                ) : null}
              </div>
              {entry.description && entry.description !== description ? (
                <p className="ext-help">{entry.description}</p>
              ) : null}
              {spec ? (
                <dl className="mcp-market-spec-grid">
                  <div>
                    <dt>
                      {t(
                        spec.mode === 'http' ? 'mcpMarket.endpointLabel' : 'mcpMarket.commandLabel',
                      )}
                    </dt>
                    <dd>
                      <code>{spec.endpoint}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>{t('mcpMarket.envLabel')}</dt>
                    <dd>
                      {spec.envNames.length > 0 ? (
                        <span className="mcp-market-badges">
                          {spec.envNames.map((name) => (
                            <code key={name}>{name}</code>
                          ))}
                        </span>
                      ) : (
                        t('mcpMarket.envNone')
                      )}
                    </dd>
                  </div>
                </dl>
              ) : null}
              {entry.issue ? (
                <p className="ext-compatibility">{extensionDetail(entry.issue)}</p>
              ) : null}
              {multiEntries ? (
                <div className="mcp-market-spec-actions">
                  <ActionButton
                    variant="default"
                    size="sm"
                    disabled={
                      !entry.revision ||
                      !!entry.issue ||
                      Boolean(entryInstalled) ||
                      install.isPending
                    }
                    onClick={() => void importEntry(entry)}
                  >
                    {entryInstalled ? t('market.imported') : t('market.import')}
                  </ActionButton>
                  {entryInstalled && onOpenAndTest ? (
                    <ActionButton size="sm" onClick={() => onOpenAndTest(entryInstalled)}>
                      <Wrench data-icon="inline-start" aria-hidden="true" />
                      {t('mcpMarket.configureAndTest')}
                    </ActionButton>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {!multiEntries ? (
        <div className="skillhub-detail-footer">
          <ErrorMessage error={error} />
          <p className="ext-help">
            {primaryInstalled ? t('market.installed') : t('mcpMarket.importHint')}
          </p>
          <ActionButton
            variant="default"
            disabled={
              !primaryEntry?.revision ||
              !!primaryEntry.issue ||
              preview.isFetching ||
              extensions.isPending ||
              Boolean(primaryInstalled) ||
              install.isPending
            }
            onClick={() => {
              if (primaryEntry) void importEntry(primaryEntry);
            }}
          >
            {primaryInstalled ? (
              <>
                <Check data-icon="inline-start" aria-hidden="true" />
                {t('market.imported')}
              </>
            ) : install.isPending ? (
              t('publicImport.importing')
            ) : (
              t('market.import')
            )}
          </ActionButton>
          {primaryInstalled && onOpenAndTest ? (
            <ActionButton onClick={() => onOpenAndTest(primaryInstalled)}>
              <Wrench data-icon="inline-start" aria-hidden="true" />
              {t('mcpMarket.configureAndTest')}
            </ActionButton>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
