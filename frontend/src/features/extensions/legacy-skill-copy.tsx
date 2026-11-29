/**
 * @file 展示旧项目 Skill 的只读列表和应用库复制入口。
 * @implementation 固定复制的来源版本，不修改旧条目或项目设置。
 * @updated 2026-11-30T02:06:00+08:00
 */
import { useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { type Extension } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import { useCopyLegacySkill } from '@/use-query/extensions/use-copy-legacy-skill';
import { isConflict, messageOf, useExtensions } from './api';
import { ActionButton, ErrorMessage, MarkdownPreview } from './components';

export function LegacySkillCopy({ projectId }: { projectId: string }) {
  const { t } = useUiTranslation('extensions');
  const query = useExtensions(projectId);
  const mutation = useCopyLegacySkill();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const items = (query.data ?? []).flatMap((item) => (item.kind === 'skill' ? [item] : []));

  async function copy(item: Extension) {
    if (mutation.busy) return;
    setNotice('');
    setError('');
    try {
      const { item: saved } = await mutation.copy(projectId, item);
      setNotice(t('globalSkills.copied', { name: saved.name }));
    } catch (cause) {
      setError(messageOf(cause, 'global'));
      if (isConflict(cause)) await query.refetch();
    }
  }

  return (
    <section
      className="grid gap-4"
      aria-label={t('globalSkills.copyView')}
      aria-busy={query.isFetching}
    >
      <p className="ext-scope-note">{t('globalSkills.copyHelp')}</p>
      <div role="status">{notice}</div>
      <ErrorMessage error={error || query.error} />
      {query.isError ? (
        <ActionButton
          className="justify-self-start"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw data-icon="inline-start" aria-hidden="true" />
          {t('common.reload')}
        </ActionButton>
      ) : null}
      {query.isPending ? <p role="status">{t('extensions.loading')}</p> : null}
      {query.isSuccess && items.length === 0 ? (
        <p className="ext-help">{t('globalSkills.noLegacy')}</p>
      ) : null}
      {items.length ? (
        <ul className="ext-card-grid">
          {items.map((item) => (
            <li className="ext-card gap-3" key={item.id}>
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h3 className="break-all font-semibold">{item.name}</h3>
                <span className="ext-version">
                  {t('extensions.versionTag', { version: item.version })}
                </span>
              </div>
              <p className="ext-card-description">
                {item.description || t('common.noDescription')}
              </p>
              <MarkdownPreview body={item.body} />
              <ActionButton
                className="self-start"
                aria-label={t('globalSkills.copyNamed', { name: item.name })}
                disabled={query.isFetching || query.isError || mutation.busy}
                onClick={() => void copy(item)}
              >
                <Copy data-icon="inline-start" aria-hidden="true" />
                {t('globalSkills.copy')}
              </ActionButton>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
