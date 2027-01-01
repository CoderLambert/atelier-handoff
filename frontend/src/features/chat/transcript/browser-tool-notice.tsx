/**
 * @file 在对话回执中提示最近失败的浏览器工具及后续恢复情况。
 * @implementation 从当前轮工具列表定位失败记录，提供完整执行轨迹入口。
 * @updated 2027-01-02T00:59:00+08:00
 */
import { Activity } from 'lucide-react';
import type { ToolCall } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { toolLabel } from '../run/stage';

export function BrowserToolNotice({
  tools,
  onTrace,
}: {
  tools: readonly ToolCall[];
  onTrace: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const browserTools = tools.filter((tool) => tool.name.startsWith('mcp__atelier__browser_'));
  const last = browserTools.findLast((tool) => tool.status === 'failed');
  if (!last) return null;
  const continued = browserTools.some(
    (tool) => tool.status === 'succeeded' && last.endedAt && tool.startedAt >= last.endedAt,
  );
  return (
    <section
      className="run-recovery"
      data-status="failed"
      aria-label={t('conversation.browserIssue')}
    >
      <div role="status">
        <strong>{t('conversation.toolFailed', { name: toolLabel(last.name, t) })}</strong>
        <p className="break-words">{last.output.slice(0, 550) || t('conversation.traceHelp')}</p>
        {continued ? <p>{t('conversation.browserContinued')}</p> : null}
      </div>
      <div className="run-recovery-actions">
        <Button type="button" variant="outline" size="sm" onClick={onTrace}>
          <Activity data-icon="inline-start" aria-hidden="true" />
          {t('conversation.browserTrace')}
        </Button>
      </div>
    </section>
  );
}
