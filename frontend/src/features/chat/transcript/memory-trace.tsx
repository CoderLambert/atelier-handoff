/**
 * @file 用户消息中的本轮记忆依据。
 * @implementation 复核任务经验、项目条目和偏好维度，失效后不再展示旧正文。
 * @updated 2027-01-01T01:57:00+08:00
 */
import { useState } from 'react';
import { Brain } from 'lucide-react';
import { projectMemoryPluginId, type MemoryTrace, matchReasonSchema } from '@shared/run/memory';
import { pluginSurfaceRegistry } from '@/app/plugins';
import { useUiTranslation } from '@/i18n';
import { useMemoryExperience } from '@/use-query/memory/use-memory-experience';
import { useMemoryLearning } from '@/use-query/memory/use-memory-learning';
import { usePersonalMemory } from '@/use-query/memory/use-personal-memory';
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
      <ul className="flex flex-col gap-3">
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

function PreferenceEntries({
  query,
  trace,
}: {
  query: ReturnType<typeof usePersonalMemory> | ReturnType<typeof useMemoryLearning>;
  trace: NonNullable<MemoryTrace['personal']>;
}) {
  const { t } = useUiTranslation('chat');
  if (query.isPending || query.isFetching) return <p role="status">{t('memory.loading')}</p>;
  if (query.isError)
    return (
      <div role="alert">
        {t('memory.failed')}{' '}
        <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
          {t('memory.retry')}
        </Button>
      </div>
    );
  const { choices } = query.data;
  const revision = 'candidates' in query.data ? query.data.version : query.data.revision;
  if (trace.revision !== revision || choices.length !== trace.entries.length)
    return <p>{t('memory.stale')}</p>;
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {trace.entries.map(({ reason }, index) => {
        const choice = choices[index];
        if (!choice) return null;
        return (
          <li className="flex flex-col gap-1" key={choice}>
            <strong>{t(`personal.choice.${choice}` as const)}</strong>
            <span className="text-muted-foreground">
              {t(
                reason === 'default'
                  ? 'memory.personalIncluded'
                  : reason === 'covered'
                    ? 'memory.personalCovered'
                    : 'memory.exception',
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function PersonalEntries({
  projectId,
  trace,
}: {
  projectId: string;
  trace: NonNullable<MemoryTrace['personal']>;
}) {
  return <PreferenceEntries trace={trace} query={usePersonalMemory(projectId)} />;
}
function LearnedEntries({
  projectId,
  trace,
}: {
  projectId: string;
  trace: NonNullable<MemoryTrace['learned']>;
}) {
  return <PreferenceEntries trace={trace} query={useMemoryLearning(projectId)} />;
}
function ExperienceEntry({ projectId, id }: { projectId: string; id: string }) {
  const { t } = useUiTranslation('chat');
  const query = useMemoryExperience(projectId);
  if (query.isPending || query.isFetching) return <p role="status">{t('experience.loading')}</p>;
  if (query.isError) return <p role="alert">{t('experience.failed')}</p>;
  const item = query.data.entries.find((e) => e.id === id && e.confirmed && e.status === 'current');
  return item ? (
    <div className="grid gap-1 text-sm">
      <p>
        {item.manager} · {item.check} · {t(`experience.cause.${item.cause}`)}
      </p>
      <p>{t(`experience.repair.${item.repair}`)}</p>
      <code className="text-xs">{item.runId}</code>
    </div>
  ) : (
    <p>{t('memory.stale')}</p>
  );
}
export function MemoryTraceButton(props: Props) {
  const { trace, projectId } = props;
  const { t } = useUiTranslation('chat');
  const [open, setOpen] = useState(false);
  const personalCount =
    trace.personal?.entries.filter((entry) => entry.reason === 'default').length ?? 0;
  const count =
    (trace.experience ? 1 : 0) +
    personalCount +
    (trace.learned?.entries.filter((entry) => entry.reason === 'default').length ?? 0) +
    trace.entries.filter((entry) => matchReasonSchema.safeParse(entry.reason).success).length;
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
          <DialogDescription>{t('memory.disclosure')}</DialogDescription>
        </DialogHeader>
        <p>{hasInput ? t(trace.sdkRead ? 'memory.sdk' : 'memory.assembled') : t('memory.none')}</p>
        <div className="flex max-h-[52vh] flex-col gap-3 overflow-y-auto">
          {trace.experience && (
            <>
              <h3 className="text-sm font-semibold">{t('experience.title')}</h3>
              {open && <ExperienceEntry projectId={projectId} id={trace.experience} />}
            </>
          )}
          {trace.learned && (
            <>
              <h3 className="text-sm font-semibold">
                {t('learning.title')} · {trace.learned.revision}
              </h3>
              {open && <LearnedEntries projectId={projectId} trace={trace.learned} />}
            </>
          )}
          {trace.personal && (
            <>
              <h3 className="text-sm font-semibold">
                {t('memory.personalSource', { version: trace.personal.revision })}
              </h3>
              {open && <PersonalEntries projectId={projectId} trace={trace.personal} />}
            </>
          )}
          {(trace.entries.length > 0 ||
            trace.omitted > 0 ||
            ['legacy', 'legacyBudget', 'paused', 'unavailable'].includes(trace.status)) && (
            <h3 className="text-sm font-semibold">{t('memory.source')}</h3>
          )}
          {trace.status !== 'checked' && <p>{t(`memory.${trace.status}` as const)}</p>}
          {open && trace.entries.length > 0 && <EntryList {...props} />}
          {trace.omitted > 0 && <p>{t('memory.other', { total: trace.omitted })}</p>}
        </div>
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
