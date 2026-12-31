/**
 * @file 提供后台会话删除与清理进度的状态指示器组件。
 * @implementation 监听会话删除状态并在清理中或重试失败时向用户展示轻量提示。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { useSessionDeletionStatuses } from '@/use-query/session-deletions/use-session-deletion-status';
import { dismissSessionDeletion, useTrackedSessionDeletions } from './operations';
import { useSessionDeletionText } from './text';
import { AppTooltip } from '@components/ui/tooltip';

export function SessionDeletionStatusIndicator() {
  const { text } = useSessionDeletionText();
  const ids = useTrackedSessionDeletions();
  const queries = useSessionDeletionStatuses(ids);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!ids.length) return null;
  const latest = queries[0];
  const latestText = text(
    latest?.isError ? 'statusFailed' : (latest?.data?.state ?? 'statusLoading'),
  );
  const summary = text(
    latest?.isError
      ? 'cleanupUnknown'
      : latest?.data?.state === 'completed'
        ? 'cleanupComplete'
        : latest?.data?.state === 'retrying'
          ? 'cleanupRetrying'
          : latest?.data
            ? 'cleanupPending'
            : 'statusLoading',
  );

  function dismiss(id: string) {
    trigger.current?.focus({ preventScroll: true });
    dismissSessionDeletion(id);
  }
  return (
    <Popover>
      <span className="sr-only" role="status">
        {latestText}
      </span>
      <PopoverTrigger asChild>
        <AppTooltip content={latestText}>
          <Button
            ref={trigger}
            className="session-cleanup-trigger"
            variant="ghost"
            size="sm"
            aria-label={text('cleanup')}
            aria-description={latestText}
          >
            <Trash2 data-icon="inline-start" aria-hidden="true" />
            <span aria-hidden="true" className="hidden xl:inline">
              {summary}
            </span>
          </Button>
        </AppTooltip>
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" aria-label={text('cleanup')} className="w-80">
        <h2 className="mb-2 font-semibold">{text('cleanup')}</h2>
        <ul className="flex max-h-72 flex-col gap-3 overflow-auto text-sm">
          {ids.map((id, index) => {
            const query = queries[index];
            const status = query?.data;
            return (
              <li key={id} className="flex flex-col items-start gap-1">
                <p>{text(status?.state ?? (query?.isError ? 'statusFailed' : 'statusLoading'))}</p>
                <bdi className="break-all text-xs text-muted-foreground">
                  {status?.rootSessionId ?? id}
                </bdi>
                {query?.isError && status && <p>{text('statusFailed')}</p>}
                {query?.isError && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={query.isFetching}
                    onClick={() => void query.refetch()}
                  >
                    {text('retry')}
                  </Button>
                )}
                {(status?.state === 'completed' || query?.isError) && (
                  <Button type="button" variant="ghost" size="xs" onClick={() => dismiss(id)}>
                    {text('dismiss')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
