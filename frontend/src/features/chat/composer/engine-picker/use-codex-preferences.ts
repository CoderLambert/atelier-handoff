/**
 * @file 应用 Codex 模型、推理强度和权限设置。
 * @implementation 快捷菜单和管理表单共用草稿更新逻辑，权限提升由确认操作提交。
 * @updated 2027-01-01T22:32:00+08:00
 */
import { useState } from 'react';
import type { Draft } from '@shared/types';
import type { CodexAccess } from '@shared/sessions/interop/codex';
import type { InteropEngine } from '@shared/sessions/interop/http';
import type { DraftChange } from '../../hooks/use-composer-attachments';

export function useCodexPreferences({
  entry,
  draft,
  disabled,
  onDraftChange,
}: {
  entry?: InteropEngine;
  draft: Draft;
  disabled: boolean;
  onDraftChange: DraftChange;
}) {
  const [confirm, setConfirm] = useState<CodexAccess>();
  const model = entry?.codexModels?.find((item) => item.model === draft.model);
  const access = draft.codexAccess ?? 'read-only';
  function change(update: (current: Draft) => Partial<Draft>) {
    if (disabled) return;
    onDraftChange((current) => {
      const patch = update(current);
      const codexAccess = patch.codexAccess ?? current.codexAccess ?? 'read-only';
      return {
        ...current,
        ...patch,
        codexAccess,
        mode: codexAccess === 'read-only' ? 'readonly' : 'edit',
        executionPreference: 'project-v1',
        approvalMode: undefined,
        effort: undefined,
      };
    });
  }

  function selectModel(next: string) {
    if (!entry?.models.includes(next) || next === draft.model) return;
    const target = entry.codexModels?.find((item) => item.model === next);
    change((current) => ({
      model: next,
      codexEffort:
        current.codexEffort && target?.efforts.includes(current.codexEffort)
          ? current.codexEffort
          : undefined,
    }));
  }

  function selectEffort(value: string) {
    const effort = model?.efforts.find((item) => item === value);
    if (value === 'default' || effort) change(() => ({ codexEffort: effort }));
  }

  function selectAccess(next: CodexAccess) {
    if (disabled || next === access) return;
    if (next === 'read-only' || (next === 'auto' && access === 'full-access'))
      change(() => ({ codexAccess: next }));
    else setConfirm(next);
  }

  return {
    model,
    access,
    confirm,
    selectModel,
    selectEffort,
    selectAccess,
    cancelAccess: () => setConfirm(undefined),
    confirmAccess: () => {
      if (confirm) change(() => ({ codexAccess: confirm }));
      setConfirm(undefined);
    },
  };
}
