/**
 * @file 用户消息中的本轮记忆依据。
 * @implementation 展开后按项目复查版本，只有实际组装且仍匹配的条目显示正文，编辑复用插件工作台。
 * @updated 2027-01-01T01:07:00+08:00
 */
import { useState } from 'react';
import { Brain } from 'lucide-react';
import { projectMemoryPluginId, type MemoryTrace, matchReasonSchema } from '@shared/run/memory';
import { pluginSurfaceRegistry } from '@/app/plugins';
import { useUiTranslation } from '@/i18n';
import { useMemoryRevisions } from '@/use-query/plugins/use-memory-revisions';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogTrigger,
  DialogClose,
} from '@components/ui/dialog';
import { AppTooltip } from '@components/ui/tooltip';

interface Props {
  projectId: string;
  runId: string;
  trace: MemoryTrace;
}

function openStudio(projectId: string, editId?: string) {
  if (pluginSurfaceRegistry.getDefinition(projectMemoryPluginId, 'memory-studio')) {
    pluginSurfaceRegistry.openSurface(projectMemoryPluginId, {
      surfaceId: 'memory-studio',
      params: { projectId, editId },
    });
  }
}

function EntryList({ projectId, runId, trace }: Props) {
  const { t } = useUiTranslation('chat');
  const query = useMemoryRevisions(projectId, runId, trace);
  const current = new Map(query.data?.map((item) => [item.revision, item]));
  const canEdit = Boolean(
    pluginSurfaceRegistry.getDefinition(projectMemoryPluginId, 'memory-studio'),
  );
  return (
    <>
      {query.isPending && <p role="status">{t('memory.loading')}</p>}
      {query.isError && (
        <div role="alert">
          {t('memory.failed')}{' '}
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t('memory.retry')}
          </Button>
        </div>
      )}
      <ul className="flex max-h-[48vh] flex-col gap-3 overflow-y-auto">
        {trace.entries.map(({ revision, reason }) => {
          const item = query.isSuccess ? current.get(revision) : undefined;
          return (
            <li key={revision} className="flex flex-col gap-1 border-t pt-2 text-sm break-words">
              <div className="flex items-center justify-between gap-2">
                <strong className="min-w-0">
                  {item?.title ?? (query.isSuccess ? t('memory.stale') : null)}
                </strong>
                {canEdit && item && (
                  <DialogClose asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => openStudio(projectId, item.id)}
                    >
                      {t('memory.edit')}
                    </Button>
                  </DialogClose>
                )}
              </div>
              <span>{t(`memory.${reason}` as const)}</span>
              {item?.line && matchReasonSchema.safeParse(reason).success && (
                <p className="whitespace-pre-wrap">{item.line}</p>
              )}
              <code className="text-xs text-muted-foreground">{revision.slice(0, 12)}</code>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function MemoryTraceButton(props: Props) {
  const { trace, projectId } = props;
  const { t } = useUiTranslation('chat');
  const [open, setOpen] = useState(false);
  const count = trace.entries.filter(
    (entry) => matchReasonSchema.safeParse(entry.reason).success,
  ).length;
  const hasInput = count > 0 || trace.status === 'legacy';
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <AppTooltip content={t('memory.turn')}>
        <DialogTrigger asChild>
          <Button type="button" size="xs" variant="ghost" aria-label={t('memory.turn')}>
            <Brain aria-hidden="true" data-icon="inline-start" />
            {count || null}
          </Button>
        </DialogTrigger>
      </AppTooltip>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('memory.turn')}</DialogTitle>
          <DialogDescription>{t('memory.source')}</DialogDescription>
        </DialogHeader>
        <p>{hasInput ? t(trace.sdkRead ? 'memory.sdk' : 'memory.assembled') : t('memory.none')}</p>
        {trace.status !== 'checked' && <p>{t(`memory.${trace.status}` as const)}</p>}
        {open && trace.entries.length > 0 && <EntryList {...props} />}
        {trace.omitted > 0 && <p>{t('memory.other', { total: trace.omitted })}</p>}
        <p className="text-xs text-muted-foreground">{t('memory.disclosure')}</p>
        {open && pluginSurfaceRegistry.getDefinition(projectMemoryPluginId, 'memory-studio') && (
          <DialogClose asChild>
            <Button type="button" variant="outline" size="sm" onClick={() => openStudio(projectId)}>
              {t('memory.manage')}
            </Button>
          </DialogClose>
        )}
      </DialogContent>
    </Dialog>
  );
}
