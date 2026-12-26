/**
 * @file 插件设置顶部的受信宿主策略卡片与插件停靠区位置设置卡片。
 * @implementation 展示 Tier 2 受信宿主全局开关与工作台插件 Dock 停靠方向选择器。
 * @updated 2026-12-26T06:32:00-08:00
 */
import { PanelBottom, PanelLeft, PanelRight, ShieldAlert } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import type { PluginDockPosition } from '@/app/plugins/slots/plugin-layout-store';

export interface TrustPolicyCardProps {
  allowTrustedHostPlugins: boolean;
  pending: boolean;
  onChange(nextAllowed: boolean): void;
}

export function TrustPolicyCard({
  allowTrustedHostPlugins,
  pending,
  onChange,
}: TrustPolicyCardProps) {
  const { t } = useUiTranslation('plugins');
  return (
    <div
      data-trusted-host-policy-card="true"
      className="border-destructive/30 bg-destructive/5 flex items-start justify-between gap-4 rounded-xl border p-4"
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="bg-destructive/15 text-destructive mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg">
          <ShieldAlert size={18} aria-hidden="true" />
        </div>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{t('trusted.policyTitle')}</span>
            <Badge variant="destructive">{t('trusted.badgeTrustedHost')}</Badge>
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            {t('trusted.policyDescription')}
          </p>
        </div>
      </div>
      <div className="shrink-0 pt-0.5">
        <Switch
          checked={allowTrustedHostPlugins}
          disabled={pending}
          aria-label={t('trusted.policyToggleLabel')}
          onCheckedChange={onChange}
        />
      </div>
    </div>
  );
}

export interface PluginDockSettingsCardProps {
  dockPosition: PluginDockPosition;
  onDockPositionChange(position: PluginDockPosition): void;
}

export function PluginDockSettingsCard({
  dockPosition,
  onDockPositionChange,
}: PluginDockSettingsCardProps) {
  const { t } = useUiTranslation('plugins');
  return (
    <div
      data-plugin-dock-settings-card="true"
      className="border-border bg-card flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="bg-muted text-foreground mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg">
          {dockPosition === 'right' ? (
            <PanelRight size={18} aria-hidden="true" />
          ) : dockPosition === 'left' ? (
            <PanelLeft size={18} aria-hidden="true" />
          ) : (
            <PanelBottom size={18} aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 space-y-1">
          <span className="text-sm font-medium">{t('dock.settingsTitle')}</span>
          <p className="text-muted-foreground text-xs leading-relaxed">
            {t('dock.settingsDescription')}
          </p>
        </div>
      </div>
      <div className="shrink-0">
        <Select
          value={dockPosition}
          onValueChange={(value) => {
            if (value === 'bottom' || value === 'right' || value === 'left') {
              onDockPositionChange(value);
            }
          }}
        >
          <SelectTrigger
            data-plugin-dock-position-select="true"
            aria-label={t('dock.settingsTitle')}
            className="h-8 w-40 text-xs"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="bottom">{t('dock.dropZone.bottom')}</SelectItem>
            <SelectItem value="right">{t('dock.dropZone.right')}</SelectItem>
            <SelectItem value="left">{t('dock.dropZone.left')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
