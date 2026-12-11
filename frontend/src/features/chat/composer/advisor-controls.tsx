/**
 * @file 封装输入框与专家顾问特性的桥接状态与渲染片段。
 * @implementation 隔离跨 feature 组合样板，向 Composer 返回冲突状态与各槽位节点，保持主输入框简洁。
 * @updated 2026-12-11T04:45:00-08:00
 */
import {
  ActiveAdvisorChip,
  AdvisorConflictBanner,
  AdvisorPickerTrigger,
  AdvisorTrustDialog,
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
}) {
  const { t } = useUiTranslation('chat');
  const advisor = useComposerAdvisor({
    projectId,
    workspaceFree,
    archived,
    boundAgent,
    mode,
    advisorId,
    onAdvisorChange,
  });

  return {
    nativeConflict: advisor.nativeConflict,
    banner: advisor.nativeConflict ? (
      <AdvisorConflictBanner onSwitchControlled={onSwitchControlled} onRemove={advisor.remove} />
    ) : null,
    chip: advisor.selected ? (
      <ActiveAdvisorChip advisor={advisor.selected} onRemove={advisor.remove} />
    ) : null,
    trigger: (
      <>
        <AdvisorPickerTrigger
          catalog={advisor.catalog}
          isPending={advisor.isPending}
          isError={advisor.isError}
          onRetry={advisor.retry}
          selectedId={advisor.selected?.id}
          disabled={archived || submitting || boundAgent}
          disabledReason={boundAgent ? t('advisors.boundAgentDisabled') : undefined}
          workspaceFree={workspaceFree}
          onSelect={advisor.select}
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
