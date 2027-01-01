/**
 * @file 组合会话输入编辑器底部工具栏（顶部默认展开的快捷操作与底部命令/模式/模型/语音/发送控件）。
 * @implementation 默认展开顶部快捷操作栏并支持按需收起，按会话引擎组合模型与权限控件，延迟加载引擎选择器并保持发送、停止与紧凑布局。
 * @updated 2027-01-01T17:58:00+08:00
 */
import {
  lazy,
  Suspense,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react';
import { ArrowUp, Ellipsis, Plus } from 'lucide-react';
import type { Draft, ReasoningEffort, Run } from '@shared/types';
import type { SideChatMode } from '@shared/sessions/side-chat';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { TextEnhanceAction, type useTextEnhancement } from '@features/text-enhancement';
import { ComposerModeSelector } from '../mode-selector';

import { ModelPicker } from '../model-picker/model-picker';
import { canLiveSwitchRunPermissionMode, type ComposerMode } from '../run/mode';
import { SideChatToggle, type SideChatToggleProps } from '../side-chat-toggle';
import { MemoryPauseMenu } from './memory-pause-menu';
import { ComposerStopButton } from './stop-button';
import { VoiceInputButton } from '../voice-input-button';
import { AppTooltip } from '@components/ui/tooltip';

const EnginePicker = lazy(() =>
  import('./engine-picker/engine-picker').then(({ EnginePicker }) => ({ default: EnginePicker })),
);

export interface ComposerToolbarProps {
  children: ReactNode;
  external: boolean;
  enginePicker?: ComponentProps<typeof EnginePicker>;
  contextUsage?: ReactNode;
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
  memory: Omit<ComponentProps<typeof MemoryPauseMenu>, 'disabled' | 'value'>;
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
  children,
  external,
  enginePicker,
  contextUsage,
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
  memory,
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
  const [moreOpen, setMoreOpen] = useState(true);
  const moreId = scopedId('composer-more-actions');

  return (
    <div className="composer-toolbar">
      <div className="composer-toolbar-left">
        {!workspaceFree && !external ? (
          <AppTooltip content={t('composer.openCommands')} side="top">
            <Button
              ref={commandLauncher}
              variant="ghost"
              size="icon-sm"
              className="composer-command-launcher"
              aria-label={t('composer.openCommands')}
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
          </AppTooltip>
        ) : null}
        {!external && (
          <AppTooltip content={t('composer.moreActions')} side="top">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="composer-more-toggle"
              aria-label={t('composer.moreActions')}
              aria-controls={moreId}
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((open) => !open)}
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </AppTooltip>
        )}
      </div>
      <div id={moreId} className="composer-more-actions" hidden={!moreOpen || external}>
        {workspaceFree ? (
          <span className="px-2 text-xs text-muted-foreground">
            {t('composer.workspaceFreeReadonly')}
          </span>
        ) : null}
        {!external && !sideChatMode && !transientCommand ? (
          <TextEnhanceAction action={enhancement} compact />
        ) : null}
        {!external && sideChatToggle ? <SideChatToggle {...sideChatToggle} /> : null}
        {!external && !workspaceFree && !discussion && !transientCommand && (
          <MemoryPauseMenu
            {...memory}
            value={draft.memoryPause}
            disabled={archived || submitting}
          />
        )}
        {!external && advisorTrigger}
        {contextUsage}
      </div>
      {children}
      <div className="composer-toolbar-right">
        <div className="composer-selection-controls">
          {enginePicker && (
            <Suspense fallback={null}>
              <EnginePicker {...enginePicker} />
            </Suspense>
          )}
          {!external && !workspaceFree && !discussion && (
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
          {!external && (
            <ModelPicker
              compact
              model={draft.model}
              effort={draft.effort}
              defaultModel={defaultModel}
              disabled={archived || submitting}
              onModelChange={onModelChange}
              onEffortChange={onEffortChange}
            />
          )}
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
        <AppTooltip
          content={sendLabel + (insertRunId ? t('composer.insertShortcut') : '')}
          side="top"
        >
          <Button
            type="submit"
            size="icon"
            className="composer-send-button shrink-0"
            disabled={!canSend || nativeConflict}
            aria-label={sendLabel}
          >
            <ArrowUp aria-hidden="true" className="size-[17px]" />
          </Button>
        </AppTooltip>
      </div>
    </div>
  );
}
