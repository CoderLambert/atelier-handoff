/**
 * @file 桌面浏览器的设置弹窗（智能体访问授权、默认主页、Vimium 与帮助说明）。
 * @implementation 从 desktop-browser.tsx 拆出以控制单文件行数；通过 props 复用主组件的查询与状态，弹窗内管理草稿与提示文案。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { isDesktopBrowserExtensionsAvailable } from '@/desktop-rpc/browser-extensions';
import { useId, useState } from 'react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import { translateError, useUiTranslation } from '@/i18n';
import { useDesktopBrowserAccess } from '@/use-query/browser/use-desktop-browser-access';
import { useUpdateDesktopBrowserAccess } from '@/use-query/browser/use-update-desktop-browser-access';
import { Settings } from 'lucide-react';
import { resetBrowserHomeUrl, saveBrowserHomeUrl } from './home-url';
import { desktopBrowserDefaultUrl } from '@shared/desktop/browser';
import { BrowserVimiumSettings } from './vimium-settings';
import { AppTooltip } from '@components/ui/tooltip';

export function DesktopBrowserSettingsDialog({
  projectId,
  homeUrl,
  onHomeUrlChange,
  access,
  updateAccess,
}: {
  projectId: string;
  homeUrl: string;
  onHomeUrlChange: (url: string) => void;
  access: ReturnType<typeof useDesktopBrowserAccess>;
  updateAccess: ReturnType<typeof useUpdateDesktopBrowserAccess>;
}) {
  const { t } = useUiTranslation('browser');
  const [homeUrlDraft, setHomeUrlDraft] = useState<string>(() => homeUrl);
  const [homeUrlNotice, setHomeUrlNotice] = useState<string | null>(null);
  const accessDescriptionId = useId();
  const accessPending = updateAccess.isPending && updateAccess.variables?.projectId === projectId;
  const accessError = updateAccess.variables?.projectId === projectId ? updateAccess.error : null;
  const agentEnabled = access.data?.enabled === true;
  const agentAvailable = access.data?.available === true && !access.isError;
  const accessFailure = access.error || accessError;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <AppTooltip content={t('settings.title')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="desktop-browser-icon"
            aria-label={t('settings.title')}
          >
            <Settings data-icon="inline-start" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </DialogTrigger>
      <DialogContent className="desktop-browser-settings">
        <DialogHeader>
          <DialogTitle>{t('settings.title')}</DialogTitle>
          <DialogDescription>{t('settings.description')}</DialogDescription>
        </DialogHeader>
        <section
          className="desktop-browser-settings-section"
          aria-label={t('settings.accessLabel')}
        >
          <h3>{t('settings.accessTitle')}</h3>
          <p role="status">
            {access.isPending
              ? t('settings.readingAccess')
              : access.isError
                ? t('settings.accessUnknown')
                : !agentAvailable
                  ? t(agentEnabled ? 'settings.unavailableEnabled' : 'settings.unavailable')
                  : agentEnabled
                    ? t('settings.enabled')
                    : t('settings.disabled')}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={t('settings.allowAgent')}
            aria-pressed={agentEnabled}
            aria-describedby={accessDescriptionId}
            disabled={
              !access.data || access.isError || accessPending || (!agentAvailable && !agentEnabled)
            }
            onClick={() => {
              if (!access.data || accessPending) return;
              updateAccess.mutate({
                projectId,
                enabled: !access.data.enabled,
                revision: access.data.revision,
              });
            }}
          >
            {accessPending
              ? t('settings.saving')
              : agentEnabled
                ? t('settings.disable')
                : t('settings.enable')}
          </Button>
          {access.isError || accessError ? (
            <div className="desktop-browser-settings-error" role="alert">
              <p>{translateError(accessFailure, t('errors.accessFailed'))}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={access.isFetching || accessPending}
                onClick={() => {
                  updateAccess.reset();
                  void access.refetch();
                }}
              >
                {t('settings.retryAccess')}
              </Button>
            </div>
          ) : null}
        </section>
        <section
          className="desktop-browser-settings-section"
          aria-label={t('settings.homeUrl.title')}
        >
          <h3>{t('settings.homeUrl.title')}</h3>
          <p>{t('settings.homeUrl.description')}</p>
          <div className="flex items-center gap-2">
            <Input
              aria-label={t('settings.homeUrl.inputLabel')}
              value={homeUrlDraft}
              onChange={(event) => {
                setHomeUrlDraft(event.target.value);
                setHomeUrlNotice(null);
              }}
              placeholder={desktopBrowserDefaultUrl}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const saved = saveBrowserHomeUrl(homeUrlDraft);
                if (!saved) {
                  setHomeUrlNotice(t('settings.homeUrl.invalid'));
                  return;
                }
                onHomeUrlChange(saved);
                setHomeUrlDraft(saved);
                setHomeUrlNotice(t('settings.homeUrl.saved'));
              }}
            >
              {t('settings.homeUrl.save')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                const reset = resetBrowserHomeUrl();
                onHomeUrlChange(reset);
                setHomeUrlDraft(reset);
                setHomeUrlNotice(t('settings.homeUrl.resetDone'));
              }}
            >
              {t('settings.homeUrl.reset')}
            </Button>
          </div>
          {homeUrlNotice ? (
            <p className="text-xs text-muted-foreground" role="status">
              {homeUrlNotice}
            </p>
          ) : null}
        </section>
        {isDesktopBrowserExtensionsAvailable() ? (
          <BrowserVimiumSettings key={projectId} projectId={projectId} />
        ) : null}
        <section
          className="desktop-browser-settings-section"
          id={accessDescriptionId}
          aria-label={t('settings.helpLabel')}
        >
          <h3>{t('settings.helpTitle')}</h3>
          <p>{t('settings.accessHelp')}</p>
          <p>{t('settings.controlHelp')}</p>
          <p>{t('settings.tabHelp')}</p>
        </section>
      </DialogContent>
    </Dialog>
  );
}
