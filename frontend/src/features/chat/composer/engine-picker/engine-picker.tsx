/**
 * @file 连接会话引擎对话框与当前输入栏。
 * @implementation 按已核实会话展示原生扩展信任范围和清单，保留运行期间的下轮设置。
 * @updated 2027-01-01T20:27:00+08:00
 */
import { useState } from 'react';
import type { DraftChange } from '../../hooks/use-composer-attachments';
import { accessLabel, effortLabel } from '../../interop/codex-labels';
import { CodexPreferences } from './codex-preferences';
import { Cpu } from 'lucide-react';
import type { Draft, Run } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
} from '@components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@components/ui/tabs';
import { Field, FieldDescription, FieldError } from '@components/ui/field';
import { SegmentedRadioGroup } from '@components/ui/segmented-radio-group';
import { useEngines } from '@/use-query/interop/use-engines';
import { externalDraftAllowed, inspectActive } from '../../interop/selection';
import { Collaboration } from '../../interop/collaboration';
import { NewSession } from './new-session';
import { Unavailable } from '@components/session-controls/engine-status';
import { CodexExtensionPanel } from './codex-extensions';
import { EngineTools, ModelField, engineNames } from './controls';

interface Props {
  snapshot: Snapshot;
  getDraft: () => Draft;
  draft: Draft;
  newSession: boolean;
  busy: boolean;
  preferencesDisabled: boolean;
  onDraftChange: DraftChange;
  onModelChange: (model: string) => void;
  onModeChange: (mode: Draft['mode']) => void;
  onOpenSession: (id: string) => void;
  defaultModel: string;
  run?: Run;
}
export function EnginePicker(props: Props) {
  const { t } = useUiTranslation('interop');
  const { snapshot, draft, defaultModel, run, newSession, getDraft, onOpenSession } = props;
  const { session } = snapshot;
  const engine = session.engine ?? 'claude';
  const [open, setOpen] = useState(false);
  const label = t('open', { engine: engineNames[engine] });
  const projectId = snapshot.project?.id ?? '';
  const canCollaborate = !newSession && (engine === 'claude' || engine === 'codex');
  const external = engine !== 'claude';
  const permission =
    run?.sessionId === session.id &&
    snapshot.permissions.find(
      (item) => item.sessionId === session.id && item.runId === run.id && item.status === 'pending',
    );
  const approval =
    permission &&
    t('source', { source: t(permission.reason === engine + ' · native' ? 'native' : 'host') });
  const lastPrompt =
    open &&
    snapshot.messages.findLast((item) => item.sessionId === session.id && item.role === 'user');
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <AppTooltip content={label} side="top">
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            size={external ? 'sm' : 'icon-sm'}
            className={external ? 'composer-model-trigger max-w-52' : 'composer-action-btn'}
            aria-label={label}
          >
            <Cpu className={external ? 'composer-model-icon' : undefined} aria-hidden="true" />
            {external && (
              <span className="truncate">
                {engineNames[engine]} ·{' '}
                {t(engine === 'codex' ? accessLabel(draft.codexAccess) : draft.mode)} ·{' '}
                {draft.model}
                {engine === 'codex' && draft.codexEffort
                  ? ' · ' + t(effortLabel(draft.codexEffort))
                  : ''}
              </span>
            )}
          </Button>
        </DialogTrigger>
      </AppTooltip>
      <DialogContent className="text-sm wrap-anywhere">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue={newSession ? 'new' : 'current'} className="gap-4">
          <TabsList aria-label={t('title')}>
            {!newSession && <TabsTrigger value="current">{t('current')}</TabsTrigger>}
            <TabsTrigger value="new">{t('create')}</TabsTrigger>
            {canCollaborate && <TabsTrigger value="collaboration">{t('collaborator')}</TabsTrigger>}
          </TabsList>
          <TabsContent value="current" className="flex flex-col gap-4">
            {!(run && engine === 'codex') && (
              <p>
                {t('status', {
                  engine: engineNames[engine],
                  model: draft.model ?? (external ? '—' : defaultModel),
                })}
              </p>
            )}
            {approval && <p role="status">{approval}</p>}
            {external ? (
              <CurrentEngine {...props} />
            ) : (
              <FieldDescription>{t('settings')}</FieldDescription>
            )}
          </TabsContent>
          <TabsContent value="new">
            <NewSession
              projectId={projectId}
              initial={engine}
              newDraft={newSession}
              source={
                newSession ? () => getDraft().text : lastPrompt ? () => lastPrompt.text : undefined
              }
              onCreated={(id) => {
                setOpen(false);
                onOpenSession(id);
              }}
            />
          </TabsContent>
          {canCollaborate && (
            <TabsContent value="collaboration">
              <Collaboration
                projectId={projectId}
                sessionId={session.id}
                engine={engine}
                draft={draft}
                busy={props.busy}
              />
            </TabsContent>
          )}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function CurrentEngine({
  snapshot,
  draft,
  busy,
  onModeChange,
  onModelChange,
  preferencesDisabled,
  onDraftChange,
  run,
}: Props) {
  const { t } = useUiTranslation('interop');
  const { session } = snapshot;
  const projectId = snapshot.project?.id ?? '';
  const query = useEngines(projectId, session.id, true);
  const entry = inspectActive(
    query.data,
    projectId,
    session.id,
    session.engine ?? 'claude',
    snapshot.workspace?.id,
  );
  const options =
    entry?.engine === 'codex' && entry.approvalModes.includes('approval')
      ? (['readonly', 'edit'] as const)
      : (['readonly'] as const);
  if (query.isFetching) return <p role="status">{t('busy')}</p>;
  return (
    <>
      {!entry?.available || query.isError ? (
        <Unavailable reason={query.isError ? undefined : entry?.reason} />
      ) : (
        <>
          {entry.engine === 'codex' && (
            <CodexExtensionPanel sessionId={session.id} trusted={entry.codexTrusted} />
          )}
          {entry.engine === 'codex' && entry.nativePolicy === 'codex' ? (
            <CodexPreferences
              entry={entry}
              draft={draft}
              onDraftChange={onDraftChange}
              disabled={preferencesDisabled}
              run={run}
            />
          ) : (
            <>
              <ModelField
                entry={entry}
                model={draft.model}
                onChange={onModelChange}
                disabled={busy}
              />
              <Field>
                <span>{t('mode')}</span>
                <SegmentedRadioGroup<Draft['mode']>
                  ariaLabel={t('mode')}
                  value={draft.mode}
                  onChange={onModeChange}
                  disabled={busy}
                  options={options.map((value) => ({ value, label: t(value) }))}
                />
              </Field>
            </>
          )}
          <EngineTools entry={entry} mode={draft.mode} />
          {!externalDraftAllowed(entry, draft) && <FieldError>{t('invalidDraft')}</FieldError>}
        </>
      )}
      <Button
        className="self-start"
        variant="outline"
        size="sm"
        onClick={() => void query.refetch()}
      >
        {t('refresh')}
      </Button>
    </>
  );
}
