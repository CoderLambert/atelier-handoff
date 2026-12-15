/**
 * @file 封装输入框与专家顾问特性的桥接状态、/advisor 唤起与渲染片段。
 * @implementation 隔离跨 feature 组合样板，向 Composer 返回冲突状态、斜杠唤起拦截器与各槽位节点。
 * @updated 2026-12-14T22:06:00-08:00
 */
import { useState } from 'react';
import {
  ActiveAdvisorChip,
  AdvisorConflictBanner,
  AdvisorGithubImportDialog,
  AdvisorPickerTrigger,
  AdvisorTrustDialog,
  parseAdvisorSlashCommand,
  useComposerAdvisor,
} from '@features/advisors';
import { useUiTranslation } from '@/i18n';

export function useComposerAdvisorSlot({
  projectId,
  workspaceFree,
  archived,
  submitting,
  boundAgent,
  mode,
  advisorId,
  onAdvisorChange,
  onSwitchControlled,
  onClearText,
}: {
  projectId: string;
  workspaceFree: boolean;
  archived: boolean;
  submitting: boolean;
  boundAgent: boolean;
  mode: string;
  advisorId: string | undefined;
  onAdvisorChange: (advisorId: string | undefined) => void;
  onSwitchControlled: () => void;
  onClearText: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [initialQuery, setInitialQuery] = useState<string | undefined>(undefined);
  const disabled = archived || submitting || boundAgent;
  const advisor = useComposerAdvisor({
    projectId,
    workspaceFree,
    archived,
    boundAgent,
    mode,
    advisorId,
    onAdvisorChange,
  });

  function handleSlashSubmit(text: string): boolean {
    const parsed = parseAdvisorSlashCommand(text);
    if (!parsed) return false;
    onClearText();
    if (!disabled) {
      setInitialQuery(parsed.query);
      setPickerOpen(true);
    }
    return true;
  }

  return {
    nativeConflict: advisor.nativeConflict,
    advisoryLocked: Boolean(
      advisor.selected && advisor.selected.mode === 'advisory' && !advisor.nativeConflict,
    ),
    handleSlashSubmit,
    banner: advisor.nativeConflict ? (
      <AdvisorConflictBanner onSwitchControlled={onSwitchControlled} onRemove={advisor.remove} />
    ) : null,
    chip: advisor.selected ? (
      <ActiveAdvisorChip
        advisor={advisor.selected}
        catalogItems={advisor.catalog?.items}
        onRemove={advisor.remove}
        onSwitch={() => setPickerOpen(true)}
      />
    ) : null,
    trigger: (
      <>
        <AdvisorPickerTrigger
          catalog={advisor.catalog}
          isPending={advisor.isPending}
          isError={advisor.isError}
          onRetry={advisor.retry}
          selectedId={advisor.selected?.id}
          disabled={disabled}
          disabledReason={boundAgent ? t('advisors.boundAgentDisabled') : undefined}
          workspaceFree={workspaceFree}
          open={pickerOpen}
          onOpenChange={(next) => {
            setPickerOpen(next);
            if (!next) setInitialQuery(undefined);
          }}
          initialQuery={initialQuery}
          onSelect={advisor.select}
          onOpenImport={() => setImportOpen(true)}
        />
        <AdvisorGithubImportDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          projectId={workspaceFree ? undefined : projectId}
          workspaceFree={workspaceFree}
          onImported={advisor.select}
        />
        <AdvisorTrustDialog
          advisor={advisor.pendingTrust}
          onCancel={advisor.cancelTrust}
          onConfirm={advisor.confirmTrust}
        />
      </>
    ),
  };
}
