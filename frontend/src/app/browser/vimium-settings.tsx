/**
 * @file 展示桌面项目浏览器的 Vimium 安装和启停设置。
 * @implementation 原生目录选择交给桌面宿主，全局默认与项目覆盖使用查询缓存。
 * @updated 2026-11-29T12:00:00+08:00
 */
import { Button } from '@/components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import { useVimiumSettings } from '@/use-query/browser/use-vimium-settings';

const modes = ['inherit', 'on', 'off'] as const;

export function BrowserVimiumSettings({ projectId }: { projectId: string }) {
  const { t } = useUiTranslation('browser');
  const { settings, update } = useVimiumSettings(projectId);
  const error = update.error ?? settings.error;
  const data = settings.data;
  return (
    <section className="desktop-browser-settings-section" aria-label={t('extensions.title')}>
      <h3>{t('extensions.title')}</h3>
      <p>{t('extensions.warning')}</p>
      {error ? <p role="alert">{translateError(error, t('extensions.error'))}</p> : null}
      {settings.isError ? (
        <Button type="button" size="sm" variant="outline" onClick={() => void settings.refetch()}>
          {t('extensions.retry')}
        </Button>
      ) : null}
      {data ? (
        data.version ? (
          <>
            <p>{t('extensions.version', { version: data.version })}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-pressed={data.defaultEnabled}
              disabled={update.isPending}
              onClick={() =>
                update.mutate({ action: 'default', projectId, enabled: !data.defaultEnabled })
              }
            >
              {t('extensions.globalDefault')}
            </Button>
            <p>{t('extensions.project')}</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('extensions.project')}>
              {modes.map((mode) => (
                <Button
                  key={mode}
                  type="button"
                  size="sm"
                  variant={data.projectMode === mode ? 'secondary' : 'outline'}
                  aria-pressed={data.projectMode === mode}
                  disabled={update.isPending}
                  onClick={() => {
                    if (mode !== data.projectMode)
                      update.mutate({ action: 'project', projectId, mode });
                  }}
                >
                  {t(`extensions.mode.${mode}`)}
                </Button>
              ))}
            </div>
            <p role="status">
              {data.runtime === 'failed'
                ? t('extensions.failed')
                : data.runtime === 'loaded'
                  ? t('extensions.loaded')
                  : data.startupEnabled
                    ? t('extensions.waiting')
                    : t('extensions.inactive')}
              {data.restartRequired ? ` ${t('extensions.restart')}` : ''}
            </p>
          </>
        ) : (
          <>
            <p>{t('extensions.importHelp')}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={update.isPending}
              onClick={() => update.mutate({ action: 'import', projectId })}
            >
              {t('extensions.import')}
            </Button>
          </>
        )
      ) : settings.isPending ? (
        <p role="status">{t('extensions.reading')}</p>
      ) : null}
    </section>
  );
}
