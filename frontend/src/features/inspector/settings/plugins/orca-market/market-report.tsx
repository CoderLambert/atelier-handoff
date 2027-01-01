/**
 * @file Orca 兼容性报告。
 * @implementation Distinguishes checksum-verified editors, local adapters and general source analyses.
 * @updated 2027-01-01T16:51:18+08:00
 */
import type { ReactNode } from 'react';
import type { OrcaReport } from '@shared/plugins/orca-market';
import { Badge } from '@components/ui/badge';
import { MarketActions, type MarketHandoff } from './market-actions';
import { AdapterTask } from './adapter-task';
import { translateDynamic, useUiTranslation } from '@/i18n';
import { verifiedAdapter } from './verified-adapters';
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="ml-0 break-words text-sm font-medium">{children}</dd>
    </div>
  );
}
export function MarketReport({ report, ...handoff }: { report: OrcaReport } & MarketHandoff) {
  const { t, locale } = useUiTranslation('plugins');
  const a = report.analysis;
  const local = verifiedAdapter(a.id, a.version, report.url, report.commit);
  const missing = new Set(a.requirements.filter((r) => r.status === 'missing').map((r) => r.method))
    .size;
  const review = new Set(a.requirements.filter((r) => r.status === 'review').map((r) => r.method))
    .size;
  const warnings = [...new Set([...report.warnings, ...a.warnings])];
  return (
    <article aria-label={t('market.report')} className="flex flex-col gap-4 py-1">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold">{a.name}</h3>
          <span className="text-muted-foreground font-mono text-xs">
            {t('market.version', { version: a.version })}
          </span>
          <Badge variant={local ? 'secondary' : 'outline'}>
            {t(
              report.conversion.kind === 'editor'
                ? 'market.editorReviewed'
                : local
                  ? 'market.verified'
                  : 'market.unverified',
            )}
          </Badge>
        </div>
        <p className="text-muted-foreground break-all font-mono text-xs">
          {a.id} · {a.execution}
        </p>
      </header>
      {local ? <p className="settings-notice text-sm">{t('market.limited')}</p> : null}
      <MarketActions report={report} local={local} {...handoff} />
      <dl className="m-0 grid grid-cols-3 gap-4 rounded-lg border border-border p-3">
        <Fact label={t('market.coverage')}>
          {a.coverage === null
            ? t('market.unknown')
            : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
                a.coverage / 100,
              )}
        </Fact>
        <Fact label={t('market.cost')}>{t(`market.${a.cost}`)}</Fact>
        <Fact label={t('market.strategy')}>{t(`market.${a.strategy}`)}</Fact>
      </dl>
      <dl className="m-0 grid gap-3">
        <Fact label={t('market.revision')}>
          <code className="break-all text-xs">{report.url}</code>
        </Fact>
        <Fact label={t('market.permissions')}>{a.capabilities.join(', ') || t('market.none')}</Fact>
        <Fact label={t('market.contributes')}>{a.contributes.join(', ') || t('market.none')}</Fact>
      </dl>
      <div className="space-y-2">
        <h4 className="text-sm font-semibold">{t('market.methods')}</h4>
        <p className="text-muted-foreground text-xs">{t('market.gaps', { missing, review })}</p>
        {a.requirements.length ? (
          <ul className="m-0 max-h-64 list-none divide-y divide-border p-0 overflow-auto rounded-lg border border-border">
            {a.requirements.map((r, index) => (
              <li key={index} className="flex items-center gap-3 px-3 py-2 text-xs">
                <span className="min-w-0 flex-1 break-all font-mono">
                  {r.method}
                  <small className="text-muted-foreground block text-xs">
                    {r.file}:{r.line}
                  </small>
                </span>
                <Badge variant={r.status === 'missing' ? 'destructive' : 'outline'}>
                  {t(`market.${r.status}`)}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-xs">{t('market.noMethods')}</p>
        )}
      </div>
      <div className="space-y-1.5">
        <h4 className="text-sm font-semibold">{t('market.warning')}</h4>
        <p className="text-muted-foreground text-xs">{t('market.static')}</p>
        {warnings.length ? (
          <ul className="text-muted-foreground m-0 list-inside list-disc p-0 text-xs">
            {warnings.map((w) => {
              const key = 'market.warn.' + w.replaceAll('_', '.');
              const msg = translateDynamic('plugins', key);
              return <li key={w}>{msg === key ? w : msg}</li>;
            })}
          </ul>
        ) : null}
      </div>
      <AdapterTask key={report.url} url={report.url} />
    </article>
  );
}
