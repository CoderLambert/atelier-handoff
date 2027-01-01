/**
 * @file 展示 Codex 原生扩展的信任范围和当前会话的按需清单。
 * @implementation 区分显式信任、自动隔离和未报告状态，按类别展示可用、空或不可读取的清单，不提供启用操作。
 * @updated 2027-01-01T20:27:00+08:00
 */
import { useId } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { CodexExtensions } from '@shared/sessions/interop/codex';
import { useUiTranslation } from '@/i18n';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { FieldDescription, FieldError } from '@components/ui/field';
import { useCodexExtensions } from '@/use-query/interop/use-codex-extensions';

const categories = [
  ['skills', 'codexSkillsList'],
  ['plugins', 'codexPluginsList'],
  ['mcp', 'codexMcpList'],
  ['hooks', 'codexHooksList'],
] as const;

function HookName({ name }: { name: string }) {
  const { t } = useUiTranslation('interop');
  const [event, status, extra] = name.split(' · ');
  const label =
    status === 'managed'
      ? 'codexHookManaged'
      : status === 'trusted'
        ? 'codexHookTrusted'
        : status === 'untrusted'
          ? 'codexHookUntrusted'
          : status === 'modified'
            ? 'codexHookModified'
            : undefined;
  if (!event || !label || extra !== undefined) return <bdi>{name}</bdi>;
  return (
    <>
      <bdi>{event}</bdi> · {t(label)}
    </>
  );
}

export function CodexExtensionList({ data }: { data: CodexExtensions }) {
  const { t } = useUiTranslation('interop');
  return (
    <div className="flex max-h-60 flex-col gap-2 overflow-y-auto text-xs">
      <FieldDescription>{t('codexReported')}</FieldDescription>
      {categories.map(([key, label]) => {
        const entries = data[key];
        const skipped = entries === null && !data.trusted && key !== 'skills';
        return (
          <div key={key} className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-2">
            <strong>{t(label)}</strong>
            {entries?.length ? (
              <ul
                aria-label={t(label)}
                className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0"
              >
                {entries.map((name, index) => (
                  <li key={index} className="min-w-0 font-mono wrap-anywhere">
                    {key === 'hooks' ? <HookName name={name} /> : <bdi>{name}</bdi>}
                  </li>
                ))}
              </ul>
            ) : (
              <span
                className={entries === null && !skipped ? 'text-warning' : 'text-muted-foreground'}
              >
                {t(
                  skipped
                    ? 'codexListSkipped'
                    : entries === null
                      ? 'codexListUnavailable'
                      : 'codexListEmpty',
                )}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function CodexExtensionPanel({
  sessionId,
  trusted,
}: {
  sessionId?: string;
  trusted?: boolean;
}) {
  const { t } = useUiTranslation('interop');
  const title = useId();
  const query = useCodexExtensions(sessionId, trusted);
  const result = query.isFetchedAfterMount ? query.data : undefined;
  const trust = result?.trusted ?? trusted;
  return (
    <section
      aria-labelledby={title}
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <strong id={title}>{t('codexExtensions')}</strong>
        <Badge variant={trust === false ? 'secondary' : 'warning'}>
          {trust !== false && <TriangleAlert data-icon="inline-start" aria-hidden="true" />}
          {t(trust === undefined ? 'codexTrustUnknown' : trust ? 'codexTrusted' : 'codexIsolated')}
        </Badge>
        {sessionId && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="ms-auto"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t(
              query.isFetching
                ? 'codexExtensionsLoading'
                : query.isError
                  ? 'codexExtensionsRetry'
                  : result
                    ? 'codexExtensionsRefresh'
                    : 'codexExtensionsRead',
            )}
          </Button>
        )}
      </div>
      <FieldDescription className={trust !== false ? 'text-foreground' : undefined}>
        {t(
          trust === undefined
            ? 'codexUnknownInfo'
            : trust
              ? 'codexTrustedInfo'
              : 'codexIsolatedInfo',
        )}{' '}
        {t('codexTools')}
      </FieldDescription>
      {query.isError && !query.isFetching && <FieldError>{t('codexExtensionsFailure')}</FieldError>}
      {result && !query.isError && !query.isFetching && <CodexExtensionList data={result} />}
    </section>
  );
}
