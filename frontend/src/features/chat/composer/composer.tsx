/**
 * @file 组合会话输入编辑器、补全、草稿上下文与发送操作。
 * @implementation 将反馈置于输入框之前，保持编辑器与草稿控制器的连接，并向会话顶栏提供用量。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { composerTextLimit } from '@shared/sessions/message-quotes';
import { cn } from '@components/ui/utils';
import { ComposerEditor } from '../editor';
import { planCommandSpan } from '../commands/model';
import type { ComposerProps } from './capabilities';
import { ComposerExtensions } from './extensions';
import { ComposerFeedback, ComposerUsage } from './feedback';
import { ComposerBoxHeader, ComposerTopBanner } from './header';
import { ComposerToolbar } from './toolbar';
import { useComposerController } from './use-composer-controller';

export type { DraftChange } from '../hooks/use-composer-attachments';
export type { ComposerProps } from './capabilities';
export function Composer(props: ComposerProps) {
  const {
    snapshot,
    newSession = false,
    sideChatMode,
    sideChatToggle,
    draft,
    commands,
    editingMessage = false,
    draftActionError = '',
    onRemoveQuote,
    onModelChange,
    onEffortChange,
    onModeChange,
    onDraftChange,
    onStop,
    modeNotice,
    submitting,
  } = props;
  const ctrl = useComposerController(props);
  const { t, caps, attachments, commandInput, enhancement, keymap } = ctrl;

  return (
    <form
      className="composer chat-composer"
      aria-label={t('composer.writeTask')}
      data-file-drag={attachments.dragging}
      {...ctrl.dragProps}
      onSubmit={(event) => {
        event.preventDefault();
        void ctrl.submit();
      }}
    >
      <ComposerTopBanner
        snapshot={snapshot}
        archived={caps.archived}
        advisorBanner={ctrl.advisorSlot.banner}
        onPickStarter={(starter) => {
          enhancement.cancel();
          onDraftChange((prev) => ({ ...prev, text: starter, composerReferences: undefined }));
          ctrl.input?.focus();
        }}
      />
      <ComposerFeedback
        scopedId={ctrl.scopedId}
        dragging={attachments.dragging}
        dropAllowed={ctrl.dropAllowed}
        submitting={submitting}
        busy={attachments.busy}
        stopping={caps.stopping}
        runStatus={caps.run?.status}
        discussion={caps.discussion}
        mode={caps.mode}
        queueing={caps.queueing}
        insertRunId={caps.insertRunId}
        draftActionError={draftActionError}
        hasUnsupportedImageAttachment={attachments.hasUnsupportedImageAttachment}
        quoteTooLong={caps.quoteTooLong}
        voiceError={ctrl.voiceError}
        modeNotice={modeNotice}
        errorText={ctrl.errorText}
        archived={caps.archived}
        projectUnavailable={!snapshot.workspace && !caps.directoryAvailable}
        fileInput={ctrl.fileInput}
        fileAccept={attachments.fileAccept}
        onFilesSelected={attachments.queueUpload}
      />
      <div className="composer-box">
        <ComposerBoxHeader
          advisorChip={ctrl.advisorSlot.chip}
          commands={commands}
          command={commandInput.command}
          pickedPlan={commandInput.pickedPlan}
          transient={commandInput.transient}
          blockedInput={caps.planBlockedInput}
          blockedRun={caps.planBlockedRun}
          commandStatusId={ctrl.commandStatusId}
          onExitCommand={ctrl.exitCommandMode}
          discussion={caps.discussion}
          scopedId={ctrl.scopedId}
          mode={caps.mode}
          readonlyProfile={caps.readonlyProfile}
          draft={draft}
          newSession={newSession}
          sessionId={ctrl.sessionId}
          attachments={snapshot.attachments}
          uploads={attachments.uploads}
          removing={attachments.removing}
          archived={caps.archived}
          submitting={submitting}
          editingMessage={editingMessage}
          onDraftChange={onDraftChange}
          onRemoveAttachment={attachments.removeAttachment}
          onDismissUpload={attachments.dismissUpload}
          onRemoveQuote={onRemoveQuote}
        />
        <ComposerExtensions
          snapshot={snapshot}
          newSession={newSession}
          workspaceFree={caps.workspaceFree}
          discussion={caps.discussion}
          archived={caps.archived}
          submitting={submitting}
          projectId={ctrl.projectId}
          sessionId={ctrl.sessionId}
          skillScope={ctrl.skillScope}
          sessionSkills={ctrl.sessionSkills}
          skillsDisabled={caps.skillsDisabled}
          canPickContext={caps.canPickContext}
          draft={draft}
          mode={caps.mode}
          onDraftChange={onDraftChange}
          input={ctrl.input}
          planningNext={caps.planningNext}
          commandLauncher={ctrl.commandLauncher}
          commandMenuId={ctrl.commandMenuId}
          commandMenuOpen={ctrl.commandMenuOpen}
          launcherDisabled={ctrl.launcherDisabled}
          closeCommandMenu={ctrl.closeCommandMenu}
          planArgument={Boolean(commandInput.command) || commandInput.pickedPlan}
          onUpload={ctrl.openUpload}
          uploadUnavailableHint={caps.planAttachmentHint ? t(caps.planAttachmentHint) : undefined}
          leaveTemporaryCommand={ctrl.leaveTemporaryCommand}
          contextOpen={ctrl.contextOpen}
          setContextOpen={ctrl.setContextOpen}
          onPickPlan={commands ? commandInput.pickPlan : undefined}
          onPickCompact={commands ? commandInput.pickCompact : undefined}
          onDismissPlan={commandInput.transient ? ctrl.exitCommandMode : undefined}
          extraShortcuts={ctrl.pluginCommands.shortcuts}
          planDisabled={caps.planPending}
          composing={keymap.composing}
          pickerKeyHandlerRef={ctrl.pickerKeyHandlerRef}
          run={caps.run}
        />
        <ComposerToolbar
          workspaceFree={caps.workspaceFree}
          discussion={caps.discussion}
          sideChatMode={sideChatMode}
          sideChatToggle={sideChatToggle}
          transientCommand={commandInput.transient}
          commandLauncher={ctrl.commandLauncher}
          commandMenuId={ctrl.commandMenuId}
          commandMenuOpen={ctrl.commandMenuOpen}
          launcherDisabled={ctrl.launcherDisabled}
          onToggleCommandMenu={() => {
            ctrl.input?.focus();
            ctrl.setCommandMenuOpen(!ctrl.commandMenuOpen);
          }}
          enhancement={enhancement}
          advisorTrigger={ctrl.advisorSlot.trigger}
          memory={{
            projectId: ctrl.projectId,
            newSession,
            sessionDisabled: snapshot.session.memoryDisabled,
            onChange: (memoryPause) => onDraftChange((prev) => ({ ...prev, memoryPause })),
          }}
          advisoryLocked={ctrl.advisorSlot.advisoryLocked}
          nativeConflict={ctrl.advisorSlot.nativeConflict}
          mode={caps.mode}
          nativeAvailable={caps.nativeAvailable}
          readonlyProfile={caps.readonlyProfile}
          readonlySideChat={caps.readonlySideChat}
          run={caps.run}
          sessionId={ctrl.sessionId}
          scopedId={ctrl.scopedId}
          archived={caps.archived}
          submitting={submitting}
          planningNext={caps.planningNext}
          hasQueuedMessages={caps.hasQueuedMessages}
          onModeChange={onModeChange}
          draft={draft}
          defaultModel={props.defaultModel}
          onModelChange={onModelChange}
          onEffortChange={onEffortChange}
          stopping={caps.stopping}
          onStop={onStop}
          editorDisabled={ctrl.editorDisabled}
          onVoiceError={ctrl.setVoiceError}
          onVoiceTranscript={ctrl.handleVoiceTranscript}
          canSend={ctrl.canSend}
          sendLabel={ctrl.sendLabel}
          insertRunId={caps.insertRunId}
          contextUsage={
            <ComposerUsage
              sample={ctrl.contextSample}
              sessionUsage={ctrl.sessionUsage}
              sessionId={ctrl.sessionId}
              compactDisabled={
                caps.archived || submitting || Boolean(caps.run) || caps.hasQueuedMessages
              }
            />
          }
        >
          <ComposerEditor
            ref={ctrl.bindInput}
            id={ctrl.scopedId('prompt-input')}
            className="composer-editor"
            aria-labelledby={ctrl.scopedId('prompt-label')}
            maxLength={composerTextLimit}
            initialText={commandInput.text}
            initialReferences={draft.composerReferences}
            highlightRange={commands ? planCommandSpan : undefined}
            disabled={ctrl.editorDisabled}
            aria-invalid={
              Boolean(commands?.commandError || (!commandInput.command && caps.quoteTooLong)) ||
              undefined
            }
            aria-keyshortcuts={caps.insertRunId ? 'Control+Enter Alt+Enter' : undefined}
            aria-describedby={cn(
              ctrl.scopedId('input-help'),
              ctrl.scopedId('chat-composer-error'),
              editingMessage && ctrl.scopedId('composer-edit-help'),
              commands && ctrl.commandStatusId,
            )}
            placeholder={t(
              caps.planningNext
                ? 'commands.planPlaceholder'
                : caps.discussion
                  ? 'sideChat.inputPlaceholder'
                  : 'composer.placeholder',
            )}
            onCompositionStart={keymap.onCompositionStart}
            onCompositionEnd={keymap.onCompositionEnd}
            onKeyDownCapture={keymap.onKeyDown}
            onPasteCapture={(event) =>
              attachments.handlePaste(
                event,
                commandInput.blocksAttachments(event.clipboardData.getData('text/plain')),
              )
            }
            onChange={(event) => {
              if (ctrl.commandMenuOpen) ctrl.setCommandMenuOpen(false);
              enhancement.invalidate();
              commands?.clearError();
              commandInput.change(event.text);
            }}
          />
        </ComposerToolbar>
      </div>
    </form>
  );
}
