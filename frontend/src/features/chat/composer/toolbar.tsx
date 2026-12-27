/**
 * @file 组合会话输入编辑器底部工具栏（左侧命令/增强/顾问入口与右侧模式/上下文/模型/语音/发送控件）。
 * @implementation 从 composer.tsx 抽离的纯视图工具栏组件，复用现有 Button、ModelPicker、VoiceInputButton 等控件。
 * @updated 2026-12-27T04:04:00-06:00
 */
import type { ReactNode, RefObject } from 'react';
import { ArrowUp, Plus } from 'lucide-react';
import type { Draft, ReasoningEffort, Run } from '@shared/types';
import type { SideChatMode } from '@shared/sessions/side-chat';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { TextEnhanceAction, type useTextEnhancement } from '@features/text-enhancement';
import type { selectContextUsage } from '../context/usage-model';
import { ContextUsagePopover } from '../context/usage-popover';
import { ComposerModeSelector } from '../mode-selector';
import { ModelPicker } from '../model-picker/model-picker';
import { canLiveSwitchRunPermissionMode, type ComposerMode } from '../run/mode';
import { SideChatToggle, type SideChatToggleProps } from '../side-chat-toggle';
import { ComposerStopButton } from './stop-button';
import { VoiceInputButton } from '../voice-input-button';

export interface ComposerToolbarProps {
  workspaceFree: boolean;
  discussion: boolean;
  sideChatMode?: SideChatMode;
  sideChatToggle?: SideChatToggleProps;
  transientCommand: boolean;
  commandLauncher: RefObject<HTMLButtonElement | null>;
  commandMenuId: string;
  commandMenuOpen: boolean;
  launcherDisabled: boolean;
  onToggleCommandMenu: () => void;
  enhancement: ReturnType<typeof useTextEnhancement>;
  advisorTrigger: ReactNode;
  advisoryLocked: boolean;
  nativeConflict: boolean;
  mode: ComposerMode;
  nativeAvailable: boolean;
  readonlyProfile: boolean;
  readonlySideChat: boolean;
  run?: Run;
  sessionId: string;
  scopedId: (id: string) => string;
  archived: boolean;
  submitting: boolean;
  planningNext: boolean;
  hasQueuedMessages: boolean;
  onModeChange: (mode: ComposerMode) => void;
  contextSample?: ReturnType<typeof selectContextUsage>;
  draft: Draft;
  defaultModel: string;
  onModelChange: (model?: string) => void;
  onEffortChange: (effort?: ReasoningEffort) => void;
  stopping: boolean;
  onStop: (runId: string) => void;
  editorDisabled: boolean;
  onVoiceError: (message: string) => void;
  onVoiceTranscript: (transcript: string) => void;
  canSend: boolean;
  sendLabel: string;
  insertRunId?: string;
}

export function ComposerToolbar({
  workspaceFree,
  discussion,
  sideChatMode,
  sideChatToggle,
  transientCommand,
  commandLauncher,
  commandMenuId,
  commandMenuOpen,
  launcherDisabled,
  onToggleCommandMenu,
  enhancement,
  advisorTrigger,
  advisoryLocked,
  nativeConflict,
  mode,
  nativeAvailable,
  readonlyProfile,
  readonlySideChat,
  run,
  sessionId,
  scopedId,
  archived,
  submitting,
  planningNext,
  hasQueuedMessages,
  onModeChange,
  contextSample,
  draft,
  defaultModel,
  onModelChange,
  onEffortChange,
  stopping,
  onStop,
  editorDisabled,
  onVoiceError,
  onVoiceTranscript,
  canSend,
  sendLabel,
  insertRunId,
}: ComposerToolbarProps) {
  const { t } = useUiTranslation('chat');

  return (
    <div className="composer-toolbar">
      <div className="composer-toolbar-left">
        {!workspaceFree ? (
          <Button
            ref={commandLauncher}
            variant="ghost"
            size="icon-sm"
            className="composer-command-launcher"
            aria-label={t('composer.openCommands')}
            title={t('composer.openCommands')}
            aria-haspopup="listbox"
            aria-expanded={commandMenuOpen}
            aria-controls={commandMenuOpen ? `${commandMenuId}-list` : undefined}
            disabled={launcherDisabled}
            onMouseDown={(event) => {
              if (event.button === 0) event.preventDefault();
            }}
            onClick={onToggleCommandMenu}
          >
            <Plus aria-hidden="true" />
          </Button>
        ) : (
          <span className="px-2 text-xs text-muted-foreground">
            {t('composer.workspaceFreeReadonly')}
          </span>
        )}
        {!sideChatMode && !transientCommand ? (
          <TextEnhanceAction action={enhancement} compact />
        ) : null}
        {sideChatToggle ? <SideChatToggle {...sideChatToggle} /> : null}
        {advisorTrigger}
      </div>
      <div className="composer-toolbar-right">
        <div className="flex min-w-0 items-center gap-1.5">
          {!workspaceFree && !discussion && (
            <ComposerModeSelector
              mode={mode}
              nativeExecution={nativeAvailable}
              readonlyProfile={readonlyProfile}
              controlledOnly={Boolean(sideChatMode)}
              editUnavailable={readonlySideChat}
              advisoryLocked={advisoryLocked}
              liveSwitchable={canLiveSwitchRunPermissionMode(run, sessionId, sideChatMode)}
              helpId={scopedId('composer-mode-help')}
              disabled={archived || submitting || planningNext}
              onModeChange={onModeChange}
            />
          )}
          {contextSample && (
            <ContextUsagePopover
              sample={contextSample}
              sessionId={sessionId}
              compactDisabled={archived || submitting || Boolean(run) || hasQueuedMessages}
            />
          )}
          <ModelPicker
            compact
            model={draft.model}
            effort={draft.effort}
            defaultModel={defaultModel}
            disabled={archived || submitting}
            onModelChange={onModelChange}
            onEffortChange={onEffortChange}
          />
        </div>
        {run && (
          <ComposerStopButton
            run={run}
            stopping={stopping}
            hasQueuedMessages={hasQueuedMessages}
            onStop={onStop}
          />
        )}
        <VoiceInputButton
          disabled={editorDisabled || submitting}
          onError={onVoiceError}
          onTranscript={onVoiceTranscript}
        />
        <Button
          type="submit"
          size="icon"
          className="composer-send-button shrink-0"
          disabled={!canSend || nativeConflict}
          aria-label={sendLabel}
          title={sendLabel + (insertRunId ? t('composer.insertShortcut') : '')}
        >
          <ArrowUp aria-hidden="true" className="size-[17px]" />
        </Button>
      </div>
    </div>
  );
}
