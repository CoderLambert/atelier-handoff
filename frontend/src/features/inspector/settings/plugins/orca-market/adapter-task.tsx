/**
 * @file 生成可供用户确认并交给现有会话的 Orca 适配任务。
 * @implementation 任务仅接收已锁定且适合 shell 参数的 GitHub 来源，通过显式复制避免覆盖草稿或自动发送。
 * @updated 2027-01-01T03:15:15+08:00
 */
import { SettingsOriginDraftButton } from './settings-origin-draft';
import { workbenchPluginBridge } from '@/app/plugins/host-sdk/workbench-bridge-registry';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '@components/ui/button';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';
export function AdapterTask({ url }: { url: string }) {
  const { t } = useUiTranslation('plugins');
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<'copied' | 'copyFailed' | 'inserted' | 'insertFailed'>();
  const appRouter = useRouter({ warn: false });
  const settingsRoute = appRouter?.state.location.pathname.startsWith('/settings');
  const context = workbenchPluginBridge.getActiveContext();
  if (
    !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/tree\/[a-f0-9]{40}(?:\/[\w.-]+)*$/u.test(url) ||
    url.split('/').some((p) => p === '.' || p === '..')
  )
    return null;
  const task = t('market.taskPrompt', { url });
  return (
    <section className="space-y-2 border-t border-border pt-3">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {t('market.adapt')}
      </Button>
      {expanded && (
        <div className="space-y-2">
          <p className="text-muted-foreground text-xs">{t('market.taskHint')}</p>
          <Textarea aria-label={t('market.taskLabel')} value={task} readOnly rows={4} />
          {!settingsRoute && context.projectId && context.sessionId ? (
            <Button
              type="button"
              size="sm"
              disabled={status === 'inserted'}
              onClick={() =>
                void (async () => {
                  const now = workbenchPluginBridge.getActiveContext();
                  if (now.sessionId !== context.sessionId || now.projectId !== context.projectId) {
                    setStatus('insertFailed');
                    return;
                  }
                  try {
                    const result = await workbenchPluginBridge.insertToComposer({
                      text: task,
                      mode: 'append',
                      focus: true,
                    });
                    setStatus(result.ok ? 'inserted' : 'insertFailed');
                  } catch {
                    setStatus('insertFailed');
                  }
                })()
              }
            >
              {t('market.insert')}
            </Button>
          ) : (
            <SettingsOriginDraftButton
              task={task}
              inserted={status === 'inserted'}
              onResult={(ok) => setStatus(ok ? 'inserted' : 'insertFailed')}
            />
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              void (async () => {
                try {
                  await writeClipboardText(task);
                  setStatus('copied');
                } catch {
                  setStatus('copyFailed');
                }
              })()
            }
          >
            {t('market.copy')}
          </Button>
          {status && (
            <span role="status" className="ml-2 text-xs">
              {t(`market.${status}`)}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
