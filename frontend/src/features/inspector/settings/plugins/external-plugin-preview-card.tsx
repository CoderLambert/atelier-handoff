/**
 * @file 渲染单个外部插件安装/升级的安全预览卡片及权限标签映射。
 * @implementation 展示插件元数据、版本升级或 Orca 同版本适配包更新提示、GitHub Commit SHA 或本地路径、SHA-256 摘要、权限清单与 Tier 2 受信宿主高危风险确认开关。
 * @updated 2027-01-01T02:34:33+08:00
 */
import { ShieldAlert } from 'lucide-react';
import type { ExternalPluginPermission, ExternalPluginPreviewResponse } from '@shared/plugins';
import { Badge } from '@components/ui/badge';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { canDevReloadPreview } from './local-plugin-batch';

export const PERMISSION_LABEL_KEY = {
  storage: 'permission.storage',
  'mcp-tools': 'permission.mcpTools',
  'backend-worker': 'permission.backendWorker',
  network: 'permission.network',
  'workspace-fs:read': 'permission.workspaceFsRead',
  'workspace-fs:write': 'permission.workspaceFsWrite',
  'git:read': 'permission.gitRead',
  'git:write': 'permission.gitWrite',
  credentials: 'permission.credentials',
  'workspace-events': 'permission.workspaceEvents',
  terminal: 'permission.terminal',
} as const satisfies Record<ExternalPluginPermission, string>;

export interface ExternalPluginPreviewCardProps {
  preview: ExternalPluginPreviewResponse;
  orcaContentUpdate?: boolean;
  allowTrustedHostPlugins: boolean;
  trustedConfirmed: boolean;
  disabled: boolean;
  onTrustedConfirmedChange(checked: boolean): void;
}

export function ExternalPluginPreviewCard({
  preview,
  orcaContentUpdate = false,
  allowTrustedHostPlugins,
  trustedConfirmed,
  disabled,
  onTrustedConfirmedChange,
}: ExternalPluginPreviewCardProps) {
  const { t } = useUiTranslation('plugins');
  const isTrustedHost = preview.trustLevel === 'trusted-host';
  const canDevReload = canDevReloadPreview(preview);
  const needsTrustedHostConfirm = isTrustedHost && !canDevReload;
  const blockedByPolicy = isTrustedHost && !allowTrustedHostPlugins;

  return (
    <div
      data-single-plugin-preview="true"
      className="border-border bg-muted/25 space-y-3.5 rounded-xl border p-4 text-xs"
    >
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-foreground text-sm font-semibold">{preview.manifest.name}</span>
          <Badge variant="outline">{preview.manifest.version}</Badge>
          <Badge variant="secondary" className="font-mono">
            {preview.manifest.id}
          </Badge>
          <Badge variant={isTrustedHost ? 'destructive' : 'outline'}>
            {t(isTrustedHost ? 'trusted.badgeTrustedHost' : 'trusted.badgeSandboxed')}
          </Badge>
        </div>
        <p className="text-muted-foreground leading-relaxed">{preview.manifest.description}</p>
      </div>

      {preview.existingVersion ? (
        <div className="border-border/70 bg-card/80 text-foreground rounded-lg border px-3 py-2 font-medium">
          {orcaContentUpdate
            ? t('external.orca.contentUpdate', { version: preview.manifest.version })
            : t('external.upgradeNotice', {
                current: preview.existingVersion,
                next: preview.manifest.version,
              })}
        </div>
      ) : null}

      <div className="border-border/70 bg-card/60 space-y-1.5 rounded-lg border p-3">
        {preview.source.kind === 'github' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground shrink-0">{t('external.commitSha')}:</span>
            <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-2xs break-all">
              {preview.source.commitSha}
            </code>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground shrink-0">{t('external.localSource')}:</span>
            <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-2xs break-all">
              {preview.source.path}
            </code>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground shrink-0">{t('trusted.digestLabel')}:</span>
          <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-2xs break-all">
            {preview.packageDigest}
          </code>
        </div>
        <div className="text-muted-foreground">
          {t('external.packageFiles', {
            count: preview.files.length,
            size: Math.max(1, Math.ceil(preview.totalBytes / 1024)),
          })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-foreground font-medium">{t('external.permissionsHeading')}</div>
        {preview.manifest.permissions.length === 0 ? (
          <p className="text-muted-foreground">{t('external.permissionsNone')}</p>
        ) : (
          <ul className="space-y-1.5">
            {preview.manifest.permissions.map((perm) => {
              const isAdded =
                Boolean(preview.existingVersion) && preview.addedPermissions.includes(perm);
              return (
                <li key={perm} className="flex flex-wrap items-center gap-2">
                  <Badge variant={isAdded ? 'destructive' : 'outline'} className="font-mono">
                    {perm}
                  </Badge>
                  <span className="text-muted-foreground">{t(PERMISSION_LABEL_KEY[perm])}</span>
                  {isAdded ? (
                    <Badge variant="destructive">{t('external.addedPermissionBadge')}</Badge>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {blockedByPolicy ? (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 text-destructive rounded-lg border p-3 leading-relaxed"
        >
          {t('trusted.policyDisabledAlert')}
        </div>
      ) : null}

      {preview.trustEscalation ? (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 text-destructive rounded-lg border p-3 font-medium leading-relaxed"
        >
          {t('trusted.escalationAlert')}
        </div>
      ) : null}

      {canDevReload && !blockedByPolicy ? (
        <div className="border-border bg-card/80 text-muted-foreground rounded-lg border p-3 leading-relaxed">
          {t('trusted.localDevReloadHint')}
        </div>
      ) : null}

      {needsTrustedHostConfirm && !blockedByPolicy ? (
        <div
          data-trusted-host-risk-box="true"
          className="border-destructive/50 bg-destructive/10 space-y-2.5 rounded-lg border p-3.5"
        >
          <div className="text-destructive flex items-center gap-1.5 font-semibold">
            <ShieldAlert size={14} aria-hidden="true" />
            <span>{t('trusted.riskHeading')}</span>
          </div>
          <p className="text-destructive/90 leading-relaxed">{t('trusted.riskDescription')}</p>
          <label className="text-foreground flex cursor-pointer items-center justify-between gap-3 pt-1">
            <span className="leading-snug">{t('trusted.riskCheckboxLabel')}</span>
            <Switch
              checked={trustedConfirmed}
              disabled={disabled}
              onCheckedChange={onTrustedConfirmedChange}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}
