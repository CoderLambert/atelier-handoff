/**
 * @file 审阅引擎、模型和新会话摘要。
 * @implementation 按项目探测模型与原生扩展风险，创建或修复目标引擎并保留用户摘要。
 * @updated 2027-01-01T21:32:00+08:00
 */
import { useId, useState } from 'react';
import { localEngineIds } from '@shared/sessions/interop/local';
import type { InteropEngine } from '@shared/sessions/interop/http';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { Field, FieldDescription, FieldLabel, FieldError } from '@components/ui/field';
import { SegmentedRadioGroup } from '@components/ui/segmented-radio-group';
import { Textarea } from '@components/ui/textarea';
import { useEngines } from '@/use-query/interop/use-engines';
import { useCreateEngineSession } from '@/use-query/interop/use-create-engine-session';
import { useUpdateSessionDraft } from '@/use-query/sessions/use-update-session-draft';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
import { LocalEnginesPanel } from '@components/session-controls/local-engines';
import { Unavailable } from '@components/session-controls/engine-status';
import { CodexExtensionPanel } from './codex-extensions';
import { EngineTools, ModelField, engineNames } from './controls';

type Engine = InteropEngine['engine'];
export function NewSession({
  projectId,
  initial,
  source,
  newDraft,
  onCreated,
  collaboration = false,
}: {
  projectId: string;
  initial: Engine;
  source?: () => string;
  newDraft?: boolean;
  onCreated: (id: string) => void;
  collaboration?: boolean;
}) {
  const { t } = useUiTranslation('interop');
  const id = useId();
  const [engine, setEngine] = useState(initial);
  const [selected, setSelected] = useState<string>();
  const [summary, setSummary] = useState('');
  const [conflict, setConflict] = useState(false);
  const engines = useEngines(projectId, undefined, true, engine);
  const entry = engines.data?.engines.find((e) => e.engine === engine);
  const model = selected && entry?.models.includes(selected) ? selected : entry?.models[0];
  const reason = engines.isError
    ? undefined
    : (entry?.reason ?? (entry?.available ? 'no_models' : undefined));
  const create = useCreateEngineSession();
  const save = useUpdateSessionDraft();
  const cache = useWorkspaceCache();
  const pending = create.isPending || save.isPending;
  function submit() {
    if (engines.isError || !entry?.available || !model || !entry.models.includes(model) || pending)
      return;
    const last = create.variables;
    const draftId =
      last?.engine === engine && last.model === model ? last.draftId : crypto.randomUUID();
    setConflict(false);
    save.reset();
    create.mutate(
      { projectId, engine, model, draftId },
      {
        onSuccess: (session) => {
          const { draft } = session;
          if (!summary.trim() || draft.text === summary) {
            onCreated(session.id);
            return;
          }
          if (
            draft.text ||
            draft.attachmentIds.length ||
            draft.contextPaths.length ||
            draft.messageQuotes?.length ||
            draft.extensionSelections?.length
          ) {
            setConflict(true);
            return;
          }
          save.mutate(
            { sessionId: session.id, draft: { ...draft, text: summary } },
            {
              onSuccess: () => {
                void cache.revalidateSession(session.id);
                onCreated(session.id);
              },
            },
          );
        },
      },
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {!collaboration && (
        <SegmentedRadioGroup<Engine>
          ariaLabel={t('engine')}
          value={engine}
          disabled={pending}
          options={(['claude', ...localEngineIds] as const).map((value) => ({
            value,
            label: engineNames[value],
          }))}
          onChange={(next) => {
            setEngine(next);
            setSelected(undefined);
          }}
        />
      )}
      {engines.isLoading ? (
        <p role="status">{t('busy')}</p>
      ) : engines.isError || !entry?.available || !entry.models.length ? (
        engine === 'claude' ? (
          <div className="flex items-center justify-between gap-2">
            <Unavailable reason={reason} />
            <Button
              variant="outline"
              size="sm"
              onClick={() => void engines.refetch({ cancelRefetch: false })}
            >
              {t('refresh')}
            </Button>
          </div>
        ) : (
          <LocalEnginesPanel key={engine} engine={engine} reason={reason} />
        )
      ) : (
        <>
          {entry.engine === 'codex' && <CodexExtensionPanel trusted={entry.codexTrusted} />}
          <ModelField entry={entry} model={model} onChange={setSelected} disabled={pending} />
          {!collaboration && <EngineTools entry={entry} mode="readonly" />}
        </>
      )}
      {!collaboration && (
        <Field>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={id}>{t('summary')}</FieldLabel>
            {source && (
              <Button
                size="xs"
                variant="ghost"
                disabled={pending}
                onClick={() => setSummary(source().slice(0, 4096))}
              >
                {t(newDraft ? 'copyDraft' : 'copy')}
              </Button>
            )}
          </div>
          <Textarea
            id={id}
            disabled={pending}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            maxLength={4096}
          />
          <FieldDescription>{t('review')}</FieldDescription>
        </Field>
      )}
      {(conflict || create.isError || save.isError) && <FieldError>{t('createError')}</FieldError>}
      <Button
        className="self-end"
        disabled={
          pending || engines.isError || !entry?.available || !model || !entry.models.includes(model)
        }
        onClick={submit}
      >
        {pending
          ? t('creating')
          : collaboration
            ? t('createTarget', { engine: engineNames[engine] })
            : t('createOpen')}
      </Button>
    </div>
  );
}
