/**
 * @file 显示云端预填及普通对话的旧接口启动结果。
 * @implementation 保留标签切换、会话地址和剪贴板回退操作。
 * @updated 2027-01-02T00:00:00+08:00
 */
import { Copy, ExternalLink } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import type { CloudSessionLaunchResultItem } from '@shared/desktop/cloud-sessions';
import { useUiTranslation } from '@/i18n';
import { CLOUD_SESSION_STATUS_I18N_KEY } from '../multi-slot-control-bar';

export function LegacyLaunchResults({
  results,
  copiedId,
  onCopyPrompt,
  onSelectTab,
}: {
  results: CloudSessionLaunchResultItem[];
  copiedId: string | null;
  onCopyPrompt: (id: string, text: string) => Promise<void>;
  onSelectTab: (id: string) => Promise<void>;
}) {
  const { t } = useUiTranslation('browser');
  if (!results.length) return null;

  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3">
      <h3 className="text-xs font-medium text-muted-foreground">
        {t('cloudSessions.resultsHeading')}
      </h3>
      <ul className="flex flex-col gap-2">
        {results.map(({ branchName, status, message, sessionUrl, promptText, tabId }, index) => {
          const id = `${branchName}-${index}`;
          return (
            <li
              key={id}
              className="flex flex-col gap-1.5 rounded-md border border-border p-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 font-mono font-medium [overflow-wrap:anywhere]">
                  {branchName}
                </span>
                <Badge variant="secondary">{t(CLOUD_SESSION_STATUS_I18N_KEY[status])}</Badge>
              </div>
              <p className="text-muted-foreground">{message}</p>
              {sessionUrl ? (
                <p className="break-all font-mono text-2xs">
                  {t('cloudSessions.sessionUrl', { url: sessionUrl })}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2 pt-1">
                {tabId ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => void onSelectTab(tabId)}
                  >
                    <ExternalLink data-icon="inline-start" aria-hidden="true" />
                    {t('cloudSessions.switchTab')}
                  </Button>
                ) : null}
                {status === 'fallback_clipboard' ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => void onCopyPrompt(id, promptText)}
                  >
                    <Copy data-icon="inline-start" aria-hidden="true" />
                    {t(copiedId === id ? 'cloudSessions.copiedPrompt' : 'cloudSessions.copyPrompt')}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
