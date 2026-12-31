/**
 * @file 编排个人偏好的本地草稿、确认保存、冲突恢复和单步撤销。
 * @implementation 编辑锁定原始双版本，撤销沿用保存结果版本，冲突须主动重载才释放草稿。
 * @updated 2027-01-01T01:21:00+08:00
 */
import { useState } from 'react';
import {
  personalDimension,
  type PersonalChoice,
  type PersonalMemory,
} from '@shared/memory/personal';
import { ApiError } from '@/api/client';
import { usePersonalMemory } from '@/use-query/memory/use-personal-memory';
import { usePersonalPreview } from '@/use-query/memory/use-personal-preview';
import { useSavePersonalMemory } from '@/use-query/memory/use-save-personal-memory';

type Selection = Pick<PersonalMemory, 'choices' | 'enabled'>;
type Change = { base: PersonalMemory; selection: Selection };

export function usePersonalMemoryEditor(projectId: string, onClose: () => void) {
  const query = usePersonalMemory(projectId);
  const preview = usePersonalPreview(projectId);
  const save = useSavePersonalMemory(projectId);
  const [draft, setDraft] = useState<Change>();
  const [undo, setUndo] = useState<Change>();
  const [step, setStep] = useState<'edit' | 'review' | 'discard'>('edit');
  const selection = draft?.selection ?? query.data;
  const base = draft?.base ?? query.data;
  const conflict = save.error instanceof ApiError && save.error.status === 409;
  const busy = save.isPending || query.isFetching;

  function edit(next: Selection) {
    if (!base || busy) return;
    const changed =
      next.enabled !== base.enabled ||
      next.choices.length !== base.choices.length ||
      next.choices.some((choice) => !base.choices.includes(choice));
    setDraft(changed ? { base, selection: next } : undefined);
    if (!conflict) save.reset();
    setUndo(undefined);
  }

  function toggle(choice: PersonalChoice, checked: boolean) {
    if (!selection) return;
    const choices = selection.choices.filter(
      (item) => personalDimension(item) !== personalDimension(choice),
    );
    if (checked) choices.push(choice);
    edit({ enabled: selection.enabled, choices });
  }

  function commit(change: Change | undefined, reverting: boolean) {
    if (!change || busy || conflict) return;
    const { base, selection } = change;
    save.mutate(
      {
        revision: base.revision,
        projectRevision: base.projectRevision,
        choices: selection.choices,
        enabled: selection.enabled,
        confirmed: true,
      },
      {
        onSuccess(saved) {
          setUndo(reverting ? undefined : { base: saved, selection: base });
          setDraft(undefined);
          setStep('edit');
        },
        onError() {
          setStep('edit');
        },
      },
    );
  }

  async function reload() {
    if (busy) return;
    const result = await query.refetch();
    if (!result.isSuccess) return;
    setDraft(undefined);
    setUndo(undefined);
    save.reset();
    setStep('edit');
  }

  function close() {
    if (save.isPending) return;
    if (step !== 'edit') setStep('edit');
    else if (draft) setStep('discard');
    else onClose();
  }
  return {
    query,
    preview,
    save,
    selection,
    draft,
    busy,
    conflict,
    step,
    close,
    toggle,
    reload,
    setEnabled: (enabled: boolean) => selection && edit({ choices: selection.choices, enabled }),
    review: () => setStep('review'),
    back: () => setStep('edit'),
    confirm: () => commit(draft, false),
    undo: undo ? () => commit(undo, true) : undefined,
  };
}
