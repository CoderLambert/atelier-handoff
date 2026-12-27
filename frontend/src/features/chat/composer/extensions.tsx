/**
 * @file 组合会话输入区扩展选择器、会话技能控制与上下文文件选择弹窗。
 * @implementation 从 composer.tsx 抽离，集中管理 DraftSessionSkills、ExtensionPicker、SessionSkillsControl 与 ContextPicker 的接线。
 * @updated 2026-12-27T04:05:00-06:00
 */
import type { RefObject } from 'react';
import type { Draft, Run } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { useUiTranslation } from '@/i18n';
import {
  DraftSessionSkills,
  ExtensionPicker,
  SessionSkillsControl,
  type ExtensionPickerHandle,
  type useSessionSkills,
} from '@features/extensions';
import type { SessionSkillScope } from '@/use-query/skill-inheritance/keys';
import { ContextPicker } from '../context/picker';
import type { ComposerEditorHandle } from '../editor';
import type { DraftChange } from '../hooks/use-composer-attachments';
import type { ComposerMode } from '../run/mode';

export interface ComposerExtensionsProps {
  snapshot: Snapshot;
  newSession: boolean;
  workspaceFree: boolean;
  discussion: boolean;
  archived: boolean;
  submitting: boolean;
  projectId: string;
  sessionId: string;
  skillScope: SessionSkillScope;
  sessionSkills: ReturnType<typeof useSessionSkills>;
  skillsDisabled: boolean;
  canPickContext: boolean;
  draft: Draft;
  mode: ComposerMode;
  onDraftChange: DraftChange;
  input: ComposerEditorHandle | null;
  planningNext: boolean;
  commandLauncher: RefObject<HTMLButtonElement | null>;
  commandMenuId: string;
  commandMenuOpen: boolean;
  launcherDisabled: boolean;
  closeCommandMenu: () => void;
  planArgument: boolean;
  onUpload?: () => void;
  uploadUnavailableHint?: string;
  leaveTemporaryCommand: () => void;
  contextOpen: boolean;
  setContextOpen: (open: boolean) => void;
  onPickPlan?: () => void;
  onPickCompact?: () => void;
  onDismissPlan?: () => void;
  extraShortcuts: Parameters<typeof ExtensionPicker>[0]['extraShortcuts'];
  planDisabled: boolean;
  composing: boolean;
  pickerKeyHandlerRef: RefObject<ExtensionPickerHandle | null>;
  run?: Run;
}

export function ComposerExtensions({
  snapshot,
  newSession,
  workspaceFree,
  discussion,
  archived,
  submitting,
  projectId,
  sessionId,
  skillScope,
  sessionSkills,
  skillsDisabled,
  canPickContext,
  draft,
  mode,
  onDraftChange,
  input,
  planningNext,
  commandLauncher,
  commandMenuId,
  commandMenuOpen,
  launcherDisabled,
  closeCommandMenu,
  planArgument,
  onUpload,
  uploadUnavailableHint,
  leaveTemporaryCommand,
  contextOpen,
  setContextOpen,
  onPickPlan,
  onPickCompact,
  onDismissPlan,
  extraShortcuts,
  planDisabled,
  composing,
  pickerKeyHandlerRef,
  run,
}: ComposerExtensionsProps) {
  const { t } = useUiTranslation('chat');

  return (
    <>
      <fieldset className="chat-extension-fieldset" disabled={archived || submitting}>
        <legend className="sr-only">{t('composer.extensions')}</legend>
        {!workspaceFree && !discussion && (
          <DraftSessionSkills skills={sessionSkills} disabled={skillsDisabled} />
        )}
        {!workspaceFree && (
          <ExtensionPicker
            projectId={archived ? undefined : projectId}
            agent={snapshot.agent}
            sessionId={snapshot.workspace ? sessionId : undefined}
            skillScope={skillScope}
            sessionSkillIds={sessionSkills.draftSkillIds}
            contextAllowed={canPickContext}
            draft={draft}
            selectionMode={mode === 'readonly' ? 'readonly' : 'edit'}
            onChange={(patch) => {
              if (!skillsDisabled) onDraftChange((previous) => ({ ...previous, ...patch }));
            }}
            editor={input}
            slashOnly={discussion}
            skillsAllowed={!discussion && !planningNext}
            launcher={{
              ref: commandLauncher,
              listId: commandMenuId,
              open: commandMenuOpen,
              disabled: launcherDisabled,
              close: closeCommandMenu,
            }}
            planArgument={planArgument}
            onUpload={onUpload}
            uploadUnavailableHint={uploadUnavailableHint}
            onContext={
              canPickContext ? () => (leaveTemporaryCommand(), setContextOpen(true)) : undefined
            }
            onSkills={
              skillsDisabled || planningNext
                ? undefined
                : () => (leaveTemporaryCommand(), sessionSkills.setOpen(true))
            }
            onPlan={onPickPlan}
            onCompact={onPickCompact}
            onDismissPlan={onDismissPlan}
            extraShortcuts={extraShortcuts}
            planDisabled={planDisabled}
            composing={composing}
            keyHandlerRef={pickerKeyHandlerRef}
          />
        )}
      </fieldset>
      {!workspaceFree && !discussion && (
        <SessionSkillsControl
          canChangePolicy={!newSession}
          skills={sessionSkills}
          activeRun={run?.startedAt ? run : undefined}
          disabled={skillsDisabled}
          onCloseFocus={() => input?.focus()}
        />
      )}
      {contextOpen && canPickContext && snapshot.project ? (
        <ContextPicker
          projectId={snapshot.project.id}
          sessionId={snapshot.workspace ? sessionId : undefined}
          selectedPaths={draft.contextPaths}
          onSelect={(path) =>
            onDraftChange((previous) => ({
              ...previous,
              contextPaths: [...new Set([...previous.contextPaths, path])],
            }))
          }
          onClose={() => {
            setContextOpen(false);
            input?.focus();
          }}
        />
      ) : null}
    </>
  );
}
