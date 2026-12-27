/**
 * @file 组合会话输入区顶部提示（智能体问题、引导词、任务计划）与输入框内上下文/引用头信息。
 * @implementation 从 composer.tsx 抽离的纯视图分组组件，降低主编辑器组件体量。
 * @updated 2026-12-27T04:05:00-06:00
 */
import type { ReactNode } from 'react';
import type { Draft, Run } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { useUiTranslation } from '@/i18n';
import { cn } from '@components/ui/utils';
import { SessionCommandOverlay, type SessionCommandsHandle } from '../commands/menu';
import { TaskPlan } from '../plan/task-plan';
import { stagedAttachment } from '../staged-attachments';
import type { DraftChange } from '../hooks/use-composer-attachments';
import type { ComposerMode } from '../run/mode';
import { ComposerContextChips, ComposerQuotes } from './context';
import { ComposerAgentIssues, ComposerModeHelp, ComposerStarters } from './help';

export function ComposerTopBanner({
  snapshot,
  archived,
  taskPlanRun,
  advisorBanner,
  onPickStarter,
}: {
  snapshot: Snapshot;
  archived: boolean;
  taskPlanRun?: Run;
  advisorBanner: ReactNode;
  onPickStarter: (starter: string) => void;
}) {
  const agent = snapshot.agent;
  return (
    <>
      {agent ? <ComposerAgentIssues issues={agent.issues} canUpgrade={agent.canUpgrade} /> : null}
      {agent?.starters.length && !snapshot.messages.length && !archived ? (
        <ComposerStarters starters={agent.starters} onPick={onPickStarter} />
      ) : null}
      {taskPlanRun ? (
        <TaskPlan
          key={taskPlanRun.id}
          steps={taskPlanRun.plan}
          defaultOpen={
            taskPlanRun.plan.length <= 3 &&
            taskPlanRun.plan.some((step) => step.status !== 'completed')
          }
        />
      ) : null}
      {advisorBanner}
    </>
  );
}

export function ComposerBoxHeader({
  advisorChip,
  commands,
  command,
  pickedPlan,
  transient,
  blockedInput,
  blockedRun,
  commandStatusId,
  onExitCommand,
  discussion,
  scopedId,
  mode,
  readonlyProfile,
  draft,
  newSession,
  sessionId,
  attachments,
  uploads,
  removing,
  archived,
  submitting,
  editingMessage,
  onDraftChange,
  onRemoveAttachment,
  onDismissUpload,
  onRemoveQuote,
}: {
  advisorChip: ReactNode;
  commands?: SessionCommandsHandle;
  command: Parameters<typeof SessionCommandOverlay>[0]['command'];
  pickedPlan: boolean;
  transient: boolean;
  blockedInput: boolean;
  blockedRun: boolean;
  commandStatusId: string;
  onExitCommand: () => void;
  discussion: boolean;
  scopedId: (id: string) => string;
  mode: ComposerMode;
  readonlyProfile: boolean;
  draft: Draft;
  newSession: boolean;
  sessionId: string;
  attachments: Snapshot['attachments'];
  uploads: Parameters<typeof ComposerContextChips>[0]['uploads'];
  removing: Parameters<typeof ComposerContextChips>[0]['removing'];
  archived: boolean;
  submitting: boolean;
  editingMessage: boolean;
  onDraftChange: DraftChange;
  onRemoveAttachment: Parameters<typeof ComposerContextChips>[0]['onRemoveAttachment'];
  onDismissUpload: Parameters<typeof ComposerContextChips>[0]['onDismissUpload'];
  onRemoveQuote: (id: string) => void;
}) {
  const { t } = useUiTranslation('chat');

  return (
    <>
      {advisorChip}
      <SessionCommandOverlay
        commands={commands}
        command={command}
        pickedPlan={pickedPlan}
        transient={transient}
        blockedInput={blockedInput}
        blockedRun={blockedRun}
        statusId={commandStatusId}
        onExit={onExitCommand}
      />
      {!discussion && (
        <ComposerModeHelp
          id={scopedId('composer-mode-help')}
          mode={mode}
          readonlyProfile={readonlyProfile}
        />
      )}
      <ComposerContextChips
        contextPaths={discussion ? [] : draft.contextPaths}
        attachmentIds={draft.attachmentIds}
        stagedAttachments={
          newSession
            ? new Map(
                draft.attachmentIds.map((id) => [
                  id,
                  stagedAttachment(sessionId, id)?.file.name ?? id,
                ]),
              )
            : undefined
        }
        attachments={attachments}
        uploads={uploads}
        removing={removing}
        disabled={archived || submitting}
        onRemoveContext={(path) =>
          onDraftChange((previous) => ({
            ...previous,
            contextPaths: previous.contextPaths.filter((value) => value !== path),
          }))
        }
        onRemoveAttachment={onRemoveAttachment}
        onDismissUpload={onDismissUpload}
      />
      <div
        className={cn('composer-label', !archived && !editingMessage && 'sr-only')}
        id={scopedId('prompt-label')}
      >
        {archived
          ? t('composer.archivedLabel')
          : editingMessage
            ? t('composer.editingLabel')
            : t('composer.continue')}
      </div>
      {editingMessage ? (
        <p id={scopedId('composer-edit-help')} className="composer-edit-help">
          {t('composer.editHelp')}
        </p>
      ) : null}
      <ComposerQuotes
        quotes={draft.messageQuotes}
        disabled={archived || submitting}
        onRemoveQuote={onRemoveQuote}
      />
    </>
  );
}
