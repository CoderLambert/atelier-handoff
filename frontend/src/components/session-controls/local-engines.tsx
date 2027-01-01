/**
 * @file 在设置页和会话选择器中管理本机引擎。
 * @implementation 共用运行时状态与受控操作，按引擎展示原生登录恢复步骤与可折叠模型列表，项目能力独立复查。
 * @updated 2027-01-01T21:47:00+08:00
 */
import type { ReactNode } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  localEngineNames,
  type LocalAction,
  type LocalEngines,
} from '@shared/sessions/interop/local';
import { useUiTranslation } from '@/i18n';
import { useLocalEngines } from '@/use-query/interop/use-local-engines';
import { useUpdateLocalEngine } from '@/use-query/interop/use-update-local-engine';
import { Button } from '@components/ui/button';
import { FieldError } from '@components/ui/field';
import { Unavailable } from './engine-status';

type Entry = LocalEngines['engines'][number];

function EngineStatus({ entry, reason }: { entry: Entry; reason?: string }) {
  const { t } = useUiTranslation('interop');
  if (entry.loginPending) return <p role="status">{t('loginPending')}</p>;
  if (!entry.installed && entry.source === 'automatic')
    return <p role="status">{t('installCli', { cli: localEngineNames[entry.engine] + ' CLI' })}</p>;
  if (!entry.installed) return <Unavailable reason="missing_cli" />;
  if (!entry.enabled) return <Unavailable reason="disabled" />;
  if (
    (entry.engine === 'opencode' || entry.engine === 'pi') &&
    (reason ?? entry.reason) === 'login_required'
  )
    return <p role="status">{t('cliLogin', { engine: localEngineNames[entry.engine] })}</p>;
  if (entry.canLogin) return <p role="status">{t('loginNeeded')}</p>;
  if (entry.engine === 'acp' && entry.source === 'automatic' && entry.reason === 'login_required')
    return <p role="status">{t('loginNeeded')}</p>;
  if (reason || !entry.available) return <Unavailable reason={reason ?? entry.reason} />;
  if (!entry.models.length) return <Unavailable reason="no_models" />;
  if (entry.models.length > 4)
    return (
      <details>
        <summary className="cursor-pointer">
          {t('modelsReady', { total: entry.models.length })}
        </summary>
        <ul>
          {entry.models.map((model) => (
            <li key={model}>{model}</li>
          ))}
        </ul>
      </details>
    );
  return (
    <p role="status">
      {t('ready')} · {entry.models.join(', ')}
    </p>
  );
}

function EngineRow({
  entry,
  reason,
  busy,
  run,
  refresh,
}: {
  entry: Entry;
  reason?: string;
  busy: boolean;
  run: (action: LocalAction['action']) => void;
  refresh?: ReactNode;
}) {
  const { t } = useUiTranslation('interop');
  const inline = Boolean(refresh);
  const copilot = entry.engine === 'acp' && entry.source === 'automatic';
  const profileNote =
    entry.engine === 'pi'
      ? t('piHome')
      : entry.engine === 'opencode'
        ? t('openCodeHome')
        : undefined;
  const row = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {!inline && (
          <p className="text-muted-foreground">
            {t(entry.source)} · {t(entry.installed ? 'installed' : 'notInstalled')}
          </p>
        )}
        <EngineStatus
          entry={entry}
          reason={entry.available && inline ? (reason ?? 'unavailable') : undefined}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {entry.loginPending ? (
          <Button disabled={busy} size="sm" variant="outline" onClick={() => run('cancelLogin')}>
            {t('cancelLogin')}
          </Button>
        ) : (
          <>
            {entry.enabled && entry.canLogin && (
              <Button disabled={busy} size="sm" onClick={() => run('login')}>
                <ExternalLink aria-hidden="true" data-icon="inline-start" />
                {t('login')}
              </Button>
            )}
            {((!entry.enabled && entry.installed) || (!inline && entry.enabled)) && (
              <Button
                disabled={busy}
                size="sm"
                variant={entry.enabled ? 'outline' : 'default'}
                onClick={() => run(entry.enabled ? 'disable' : 'enable')}
              >
                {t(entry.enabled ? 'disable' : 'enable')}
              </Button>
            )}
          </>
        )}
        {refresh}
      </div>
    </div>
  );

  if (inline)
    return (
      <>
        {profileNote && entry.installed && !entry.enabled && (
          <p className="text-muted-foreground">{profileNote}</p>
        )}
        {row}
        {copilot && entry.reason === 'login_required' && (
          <p className="text-muted-foreground">{t('copilotHome')}</p>
        )}
      </>
    );
  return (
    <fieldset className="settings-form-section">
      <legend>{copilot ? t('copilotLabel') : localEngineNames[entry.engine]}</legend>
      {row}
      {profileNote ? (
        <p className="settings-help">
          {profileNote} {t(entry.engine === 'opencode' ? 'openCodeText' : 'piText')}
        </p>
      ) : (
        entry.source === 'automatic' && (
          <p className="settings-help">{t(copilot ? 'copilotHome' : 'codexHome')}</p>
        )
      )}
    </fieldset>
  );
}

export function LocalEnginesPanel({
  engine,
  reason,
}: {
  engine?: LocalAction['engine'];
  reason?: string;
}) {
  const { t } = useUiTranslation('interop');
  const query = useLocalEngines(engine);
  const change = useUpdateLocalEngine(engine);
  const entries = query.data?.engines.filter((item) => !engine || engine === item.engine);
  const busy = query.isFetching || change.isPending;
  const refresh = (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={() => {
        change.reset();
        void query.recheck();
      }}
    >
      <RefreshCw aria-hidden="true" data-icon="inline-start" />
      {t(query.isFetching ? 'busy' : 'refresh')}
    </Button>
  );
  const content = (
    <div className="flex flex-col gap-3 text-sm wrap-anywhere">
      {query.isError || (!query.isPending && !entries?.length) ? (
        engine ? (
          <Unavailable reason={reason} />
        ) : (
          <FieldError>{t('localError')}</FieldError>
        )
      ) : (
        entries?.map((entry) => (
          <EngineRow
            key={entry.engine}
            entry={entry}
            reason={reason}
            busy={busy}
            run={(action) => change.mutate({ engine: entry.engine, action })}
            refresh={engine && refresh}
          />
        ))
      )}
      {engine && (query.isError || !entries?.length) && <div>{refresh}</div>}
      {change.isError && <FieldError>{t('changeError')}</FieldError>}
    </div>
  );
  if (engine) return content;
  return (
    <section aria-labelledby="settings-engines-heading">
      <div className="settings-section-intro flex items-start justify-between gap-4">
        <div>
          <h2 id="settings-engines-heading">{t('localTitle')}</h2>
          <p>{t('localIntro')}</p>
        </div>
        {refresh}
      </div>
      {content}
    </section>
  );
}
