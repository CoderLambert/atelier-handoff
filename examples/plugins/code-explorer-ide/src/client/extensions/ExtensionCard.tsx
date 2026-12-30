/**
 * @file 渲染单个扩展条目卡片：标签徽章、启用开关、安装/卸载/重启操作、安装指引、项目覆盖栏与动态设置表单。
 * @implementation 从 ExtensionsSidebar 解耦卡片视图，复用 ExtensionSettingsPanel 与 model 状态映射函数。
 * @updated 2026-12-29T22:45:00-08:00
 */
import type {
  CustomLspServerConfig,
  EditorExtensionRuntimeItem,
  EditorExtensionScope,
} from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { resolvePlatformInstallHint } from '../types';
import { ExtensionSettingsPanel } from './ExtensionSettingsPanel';
import {
  buildCustomServerConfig,
  getKindBadgeKey,
  getRuntimeLabelKey,
  getStatusTone,
} from './model';
import { HostTooltip } from '../host-ui-registry';

export interface ExtensionCardProps {
  readonly item: EditorExtensionRuntimeItem;
  readonly projectId: string | null;
  readonly scope: EditorExtensionScope;
  readonly busy: boolean;
  readonly isInstalling: boolean;
  readonly elapsedSec: number;
  readonly confirmUninstall: boolean;
  readonly confirmDeleteCustom: boolean;
  readonly settingsExpanded: boolean;
  readonly copiedHint: boolean;
  readonly canEditCustom: boolean;
  readonly canDeleteCustom: boolean;
  readonly canViewLogs: boolean;
  readonly draftInputs: Readonly<Record<string, string>>;
  readonly redetectLabel: string;
  readonly redetectTitle: string;
  readonly resolveManifestText: (key: string) => string;
  readonly onSetEnabled: (
    extensionId: string,
    targetScope: EditorExtensionScope,
    value: boolean | null,
  ) => void;
  readonly onInstall: (extensionId: string) => void;
  readonly onRequestUninstall: (extensionId: string | null) => void;
  readonly onConfirmUninstall: (extensionId: string) => void;
  readonly onToggleSettings: (extensionId: string) => void;
  readonly onEditCustom: (server: CustomLspServerConfig) => void;
  readonly onRequestDeleteCustom: (extensionId: string | null) => void;
  readonly onConfirmDeleteCustom: (extensionId: string) => void;
  readonly onOpenLogs: (target: { readonly id: string; readonly name: string }) => void;
  readonly onOpenSnippetStudio?: (packId?: string) => void;
  readonly onRestart: (extensionId: string) => void;
  readonly onRedetect: (extensionId: string, isLsp: boolean) => void;
  readonly onCopyInstallHint: (extensionId: string, cmd: string) => void;
  readonly onDraftChange: (draftKey: string, value: string) => void;
  readonly onUpdateSetting: (extensionId: string, key: string, value: unknown) => void;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function ExtensionCard({
  item,
  projectId,
  scope,
  busy,
  isInstalling,
  elapsedSec,
  confirmUninstall,
  confirmDeleteCustom,
  settingsExpanded,
  copiedHint,
  canEditCustom,
  canDeleteCustom,
  canViewLogs,
  draftInputs,
  redetectLabel,
  redetectTitle,
  resolveManifestText,
  onSetEnabled,
  onInstall,
  onRequestUninstall,
  onConfirmUninstall,
  onToggleSettings,
  onEditCustom,
  onRequestDeleteCustom,
  onConfirmDeleteCustom,
  onOpenLogs,
  onOpenSnippetStudio,
  onRestart,
  onRedetect,
  onCopyInstallHint,
  onDraftChange,
  onUpdateSetting,
  t,
}: ExtensionCardProps) {
  const id = item.manifest.id;
  const name = resolveManifestText(item.manifest.nameKey);
  const description = resolveManifestText(item.manifest.descriptionKey);
  const tone = getStatusTone(item, isInstalling);
  const statusLabel = t(getRuntimeLabelKey(item, isInstalling));
  const isLsp = item.manifest.kind === 'lsp-server';
  const schema = item.manifest.settingsSchema ?? [];
  const hasSettings = schema.length > 0;
  const installCmd =
    !item.manifest.installable &&
    item.effectiveEnabled &&
    (item.installState === 'not-installed' || (isLsp && item.runtimeState === 'unavailable'))
      ? resolvePlatformInstallHint(item.manifest.installHints)
      : null;

  return (
    <div
      className="ce-ext-card"
      data-enabled={item.effectiveEnabled}
      data-installing={isInstalling || undefined}
    >
      <div className="ce-ext-card-top">
        <div className="ce-ext-card-heading">
          <HostTooltip content={name}>
            <span className="ce-ext-card-name">{name}</span>
          </HostTooltip>
          <div className="ce-ext-badges">
            <span className="ce-ext-badge">{t(getKindBadgeKey(item.manifest.kind))}</span>
            {item.manifest.custom && (
              <span className="ce-ext-badge ce-ext-badge--custom">
                {t('extensions.customBadge')}
              </span>
            )}
            {item.recommended && (
              <span className="ce-ext-badge ce-ext-badge--rec">
                {t('extensions.recommendedBadge')}
              </span>
            )}
            {scope === 'global' && item.projectOverride !== null && (
              <span className="ce-ext-badge ce-ext-badge--override">
                {t('extensions.projectOverrideBadge')}
              </span>
            )}
          </div>
        </div>

        {scope === 'global' && (
          <button
            type="button"
            role="switch"
            aria-checked={item.globalEnabled}
            aria-label={name}
            disabled={busy}
            className="ce-ext-switch"
            data-checked={item.globalEnabled}
            onClick={() => onSetEnabled(id, 'global', !item.globalEnabled)}
          >
            <span className="ce-ext-switch-thumb" />
          </button>
        )}
      </div>

      <div className="ce-ext-card-desc">{description}</div>

      <div className="ce-ext-card-footer">
        <div className="ce-ext-footer-meta">
          <div className="ce-ext-status" data-tone={tone}>
            <span className="ce-ext-status-dot" />
            <span className="ce-ext-status-text">{statusLabel}</span>
            {item.resolvedVersion && (
              <span className="ce-ext-version">v{item.resolvedVersion}</span>
            )}
          </div>
          {item.resolvedSource && item.resolvedSource !== 'builtin' && (
            <span className="ce-ext-lang-tag">
              {item.resolvedSource === 'workspace'
                ? t('extensions.sourceWorkspace')
                : item.resolvedSource === 'managed'
                  ? t('extensions.sourceManaged')
                  : t('extensions.sourceSystemPath')}
            </span>
          )}
        </div>

        <div className="ce-ext-footer-actions">
          {item.manifest.installable &&
            (item.installState === 'not-installed' ||
              item.installState === 'failed' ||
              isInstalling) && (
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-ext-restart-btn"
                data-installing={isInstalling || undefined}
                disabled={busy || isInstalling}
                onClick={() => onInstall(id)}
              >
                {isInstalling && <span className="ce-ext-spinner" aria-hidden="true" />}
                <span>{isInstalling ? t('extensions.installing') : t('extensions.install')}</span>
              </button>
            )}
          {item.manifest.installable &&
            item.installState === 'installed' &&
            item.resolvedSource === 'managed' &&
            (confirmUninstall ? (
              <>
                <button
                  type="button"
                  className="ce-btn ce-btn-outline ce-ext-restart-btn"
                  disabled={busy}
                  onClick={() => onConfirmUninstall(id)}
                >
                  {t('extensions.confirmUninstall')}
                </button>
                <button
                  type="button"
                  className="ce-btn ce-btn-outline ce-ext-restart-btn"
                  disabled={busy}
                  onClick={() => onRequestUninstall(null)}
                >
                  {t('extensions.cancel')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-ext-restart-btn"
                disabled={busy}
                onClick={() => onRequestUninstall(id)}
              >
                {t('extensions.uninstall')}
              </button>
            ))}
          {item.manifest.kind === 'snippet-pack' && onOpenSnippetStudio && (
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-restart-btn"
              onClick={() => onOpenSnippetStudio(id)}
            >
              {t('extensions.manageSnippets')}
            </button>
          )}
          {hasSettings && (
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-restart-btn"
              aria-expanded={settingsExpanded}
              onClick={() => onToggleSettings(id)}
            >
              {t('extensions.settings')}
            </button>
          )}
          {item.manifest.custom && canEditCustom && (
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-restart-btn"
              disabled={busy}
              onClick={() => onEditCustom(buildCustomServerConfig(item))}
            >
              {t('extensions.edit')}
            </button>
          )}
          {item.manifest.custom &&
            canDeleteCustom &&
            (confirmDeleteCustom ? (
              <>
                <button
                  type="button"
                  className="ce-btn ce-btn-danger ce-ext-restart-btn"
                  disabled={busy}
                  onClick={() => onConfirmDeleteCustom(id)}
                >
                  {t('extensions.confirmDelete')}
                </button>
                <button
                  type="button"
                  className="ce-btn ce-btn-outline ce-ext-restart-btn"
                  disabled={busy}
                  onClick={() => onRequestDeleteCustom(null)}
                >
                  {t('extensions.cancel')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-ext-restart-btn"
                disabled={busy}
                onClick={() => onRequestDeleteCustom(id)}
              >
                {t('extensions.delete')}
              </button>
            ))}
          {isLsp && projectId && item.effectiveEnabled && canViewLogs && (
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-restart-btn"
              disabled={busy || isInstalling}
              onClick={() =>
                onOpenLogs({
                  id: item.manifest.lspServerId ?? id,
                  name,
                })
              }
            >
              {t('extensions.logs')}
            </button>
          )}
          {isLsp && projectId && item.effectiveEnabled && (
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-restart-btn"
              disabled={busy || isInstalling}
              onClick={() => onRestart(id)}
            >
              {t('extensions.restart')}
            </button>
          )}
        </div>
      </div>

      {isInstalling && (
        <div
          className="ce-ext-progress"
          role="progressbar"
          aria-busy="true"
          aria-label={t('extensions.installingProgress')}
        >
          <div className="ce-ext-progress-meta">
            <span>{t('extensions.installingProgress')}</span>
            <span className="ce-ext-progress-elapsed">{elapsedSec}s</span>
          </div>
          <div className="ce-ext-progress-track">
            <div className="ce-ext-progress-bar" />
          </div>
        </div>
      )}

      {installCmd && (
        <div className="ce-ext-install-hint">
          <HostTooltip content={installCmd}>
            <code className="ce-ext-install-cmd">{installCmd}</code>
          </HostTooltip>
          <HostTooltip content={t('extensions.copyInstallCmd')}>
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-copy-btn"
              data-copied={copiedHint || undefined}
              onClick={() => onCopyInstallHint(id, installCmd)}
            >
              {copiedHint ? t('extensions.copied') : t('extensions.copy')}
            </button>
          </HostTooltip>
          <HostTooltip content={redetectTitle}>
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-ext-copy-btn"
              disabled={busy}
              onClick={() => onRedetect(id, isLsp)}
            >
              {redetectLabel}
            </button>
          </HostTooltip>
        </div>
      )}

      {scope === 'project' && projectId && (
        <div
          className="ce-ext-override-bar"
          role="radiogroup"
          aria-label={t('extensions.overrideAria', { name })}
        >
          {(
            [
              { value: null, labelKey: 'extensions.overrideInherit' },
              { value: true, labelKey: 'extensions.overrideOn' },
              { value: false, labelKey: 'extensions.overrideOff' },
            ] as const
          ).map((opt) => {
            const active = item.projectOverride === opt.value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={busy}
                className="ce-ext-override-btn"
                data-active={active}
                onClick={() => onSetEnabled(id, 'project', opt.value)}
              >
                {t(opt.labelKey)}
              </button>
            );
          })}
        </div>
      )}

      {hasSettings && settingsExpanded && (
        <ExtensionSettingsPanel
          item={item}
          schema={schema}
          busy={busy}
          draftInputs={draftInputs}
          resolveManifestText={resolveManifestText}
          onDraftChange={onDraftChange}
          onUpdateSetting={onUpdateSetting}
          t={t}
        />
      )}

      {item.lastError && (
        <HostTooltip content={item.lastError}>
          <div className="ce-ext-error-note">{item.lastError}</div>
        </HostTooltip>
      )}
    </div>
  );
}
