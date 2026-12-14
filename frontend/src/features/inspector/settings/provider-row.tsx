/**
 * @file 渲染单个自定义模型提供方列表行，展示协议、发现状态、可选快速/子代理模型档位及启停/编辑/删除操作。
 * @implementation 从 ProvidersSettingsCard 拆分单行展示逻辑，保持卡片主文件聚焦状态管理与弹窗编排。
 * @updated 2026-12-14T15:12:00+08:00
 */
import { Pencil, Trash2 } from 'lucide-react';
import type { GatewayModelCatalog, ProviderEndpoint } from '@shared/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { providerProtocolLabelKey } from './provider-draft-helpers';

type DiscoveryEntry = NonNullable<GatewayModelCatalog['discovery']['providers']>[string];

export function ProviderEndpointRow({
  provider,
  status,
  hasSavedSecret,
  disabled,
  onToggleEnabled,
  onEdit,
  onRemove,
}: {
  provider: ProviderEndpoint;
  status?: DiscoveryEntry;
  hasSavedSecret: boolean;
  disabled: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { t } = useUiTranslation('inspector');
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="truncate text-sm">{provider.name}</strong>
          <Badge variant="outline">{provider.id}</Badge>
          <Badge variant="secondary">{t(providerProtocolLabelKey(provider.protocol))}</Badge>
          {status && status.status !== 'skipped' ? (
            <Badge variant={status.status === 'ready' ? 'secondary' : 'outline'}>
              {status.status === 'ready'
                ? t('settings.providerStatusReady', { count: status.modelCount })
                : status.status === 'partial'
                  ? t('settings.providerStatusPartial', { count: status.modelCount })
                  : t('settings.providerStatusUnavailable')}
            </Badge>
          ) : null}
          {provider.fastModel ? (
            <Badge variant="outline" className="max-w-[220px] truncate" title={provider.fastModel}>
              {t('settings.providerFastModelBadge', { model: provider.fastModel })}
            </Badge>
          ) : null}
          {provider.subagentModel ? (
            <Badge
              variant="outline"
              className="max-w-[220px] truncate"
              title={provider.subagentModel}
            >
              {t('settings.providerSubagentModelBadge', { model: provider.subagentModel })}
            </Badge>
          ) : null}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {provider.baseUrl}
          {hasSavedSecret
            ? ` · ${t('settings.providerApiKeySavedBadge')}`
            : provider.apiKeyEnv
              ? ` · $${provider.apiKeyEnv}`
              : ''}
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        <Switch
          className="settings-switch"
          checked={provider.enabled}
          disabled={disabled}
          aria-label={t('settings.providerEnableToggle', { name: provider.name })}
          onCheckedChange={onToggleEnabled}
        />
        <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={onEdit}>
          <Pencil data-icon="inline-start" aria-hidden="true" />
          {t('settings.providersEdit')}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={onRemove}>
          <Trash2 data-icon="inline-start" aria-hidden="true" />
          {t('settings.providersRemove')}
        </Button>
      </div>
    </div>
  );
}
