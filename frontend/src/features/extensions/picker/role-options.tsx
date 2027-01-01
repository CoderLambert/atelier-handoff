/**
 * @file 展示角色目录预览、不可用原因与本轮点名提示。
 * @implementation 目录作为补全菜单分组，只有可插入项参与键盘导航；按短名去重展示本轮诊断。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { Bot } from 'lucide-react';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { MentionOptions } from './use-mention-options';

const sources = {
  builtin: 'picker.agentBuiltinSource',
  project_file: 'picker.agentProjectSource',
  user_file: 'picker.agentPersonalSource',
  project_profile: 'picker.agentProfileSource',
} as const;

export function MentionDiagnostics({ mentions }: { mentions: MentionOptions }) {
  const { t } = useUiTranslation('extensions');
  if (!mentions.requested.length) return null;
  return (
    <div
      role="status"
      className="max-h-32 overflow-auto text-xs text-muted-foreground [overflow-wrap:anywhere]"
    >
      {mentions.requested.map((slug) => (
        <div key={slug}>
          {t('picker.agentMention', { slug, interpolation: { prefix: '{', suffix: '}' } })} ·{' '}
          {t(mentions.diagnostic(slug))}
        </div>
      ))}
      {mentions.catalog.isError && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void mentions.catalog.refetch()}
        >
          {t('common.reload')}
        </Button>
      )}
    </div>
  );
}

export function RoleOptions({
  id,
  mentions,
  selectedIndex,
  onHoverIndex,
  onChoose,
}: {
  id: string;
  mentions: MentionOptions;
  selectedIndex: number;
  onHoverIndex: (index: number) => void;
  onChoose: (index: number) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const { catalog, visible, showRoles, options } = mentions;
  if (!showRoles) return null;
  const indices = new Map(options.map(({ key }, index) => [key, index]));
  return (
    <div role="group" aria-label={t('picker.agents')}>
      <div className="ext-completion-head">{t('picker.agentPreview')}</div>
      {catalog.isError ? (
        <div className="ext-completion-empty" role="status">
          {t('picker.agentFailed')}{' '}
          <Button type="button" variant="outline" size="sm" onClick={() => void catalog.refetch()}>
            {t('common.reload')}
          </Button>
        </div>
      ) : catalog.isPending ? (
        <div className="ext-completion-empty" role="status">
          {t('extensions.loading')}
        </div>
      ) : (
        <>
          {!catalog.data.complete && (
            <div role="status" className="ext-completion-empty">
              {t('picker.agentIncomplete')}
            </div>
          )}
          {!visible.length && (
            <div role="status" className="ext-completion-empty">
              {t('picker.agentUnavailable')}
            </div>
          )}
          {visible.map(({ item, label, reason, key }) => {
            const row = indices.get(key);
            const origin = t('picker.agentOrigin', {
              source: t(sources[item.source]),
              version: item.version.slice(0, 10),
            });
            return (
              <button
                key={key}
                type="button"
                role="option"
                tabIndex={-1}
                id={row === undefined ? undefined : `${id}-option-${row}`}
                data-option-index={row}
                aria-selected={selectedIndex === row}
                aria-disabled={Boolean(reason)}
                onPointerMove={() => row !== undefined && onHoverIndex(row)}
                onClick={() => row !== undefined && onChoose(row)}
              >
                <span className="ext-option-mark" aria-hidden="true">
                  <Bot size={16} />
                </span>
                <AppTooltip
                  content={[
                    item.name,
                    label,
                    t(reason ?? 'picker.agentReadonly'),
                    item.description,
                    item.location,
                    item.version,
                  ].join(' · ')}
                >
                  <span className="ext-option-copy">
                    <strong>
                      {label}
                      {item.name !== item.slug ? ` · ${item.name}` : ''}
                    </strong>
                    <small>
                      {t(reason ?? 'picker.agentReadonly')} · {origin}
                    </small>
                    {item.description && <small>{item.description}</small>}
                  </span>
                </AppTooltip>
              </button>
            );
          })}
          {catalog.data.issues.length > 0 && (
            <div className="ext-completion-empty" role="status">
              {t('picker.agentIssues', { count: catalog.data.issues.length })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
