/**
 * @file 展示 Codex 持续模式、分支返回和账号用量。
 * @implementation 模式和来源由草稿快照提供，统计逐项区分零与未返回，仅通过宿主导航返回原会话。
 * @updated 2027-01-01T21:45:00+08:00
 */
import type { z } from 'zod';
import type { codexActionResultSchema } from '@shared/sessions/interop/codex';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { ComposerProps } from '../composer/capabilities';
export type Usage = z.infer<typeof codexActionResultSchema>;
export function CodexCommandStatus({
  props,
  usage,
  dismiss,
  disabled,
  sideInput,
  setDefault,
}: {
  props: ComposerProps;
  usage?: Usage;
  dismiss: () => void;
  disabled: boolean;
  sideInput: boolean;
  setDefault: () => void;
}) {
  const { t, locale } = useUiTranslation('interop');
  const { snapshot, draft, onOpenSession } = props;
  const recordedOrigin = snapshot.session.draft.codexOrigin;
  const origin = recordedOrigin?.pane ? undefined : recordedOrigin;
  const statistic = (value?: number) =>
    value === undefined ? t('notReported') : value.toLocaleString(locale);
  if (!origin && !draft.codexMode && !usage && !sideInput) return null;
  return (
    <div className="mx-auto mb-2 flex max-w-(--chat-content-max-width) flex-col gap-1 text-sm">
      {(origin || draft.codexMode) && (
        <div className="flex flex-wrap items-center gap-2">
          {origin && (
            <>
              <span>{t(origin.side ? 'sideBranch' : 'regularBranch')}</span>
              {onOpenSession && (
                <Button variant="outline" size="xs" onClick={() => onOpenSession(origin.sessionId)}>
                  {t('returnParent')}
                </Button>
              )}
            </>
          )}
          {draft.codexMode && (
            <span role="status">
              {t(draft.codexMode === 'plan' ? 'planEnabled' : 'defaultEnabled')}
            </span>
          )}
          {draft.codexMode === 'plan' && (
            <Button size="xs" variant="ghost" disabled={disabled} onClick={setDefault}>
              {t('leavePlan')}
            </Button>
          )}
        </div>
      )}
      {sideInput && <p>{t('sidePaneHint')}</p>}
      {usage && (
        <section
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-2"
        >
          <span>
            {t('lifetimeTokens')} · {statistic(usage.lifetimeTokens)}
          </span>
          <span>
            {t('activeDays')} · {statistic(usage.activeDays)}
          </span>
          <span className="whitespace-pre-wrap">
            {t('rateWindows')} · {usage.usage || t('notReported')}
          </span>
          <Button size="xs" variant="ghost" onClick={dismiss}>
            {t('dismissUsage')}
          </Button>
        </section>
      )}
    </div>
  );
}
