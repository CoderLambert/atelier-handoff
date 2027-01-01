/**
 * @file 封装会话输入提交编排逻辑（发送锁、顾问斜杠命令、插件命令、临时规划命令与草稿校验）。
 * @implementation 从 composer.tsx 抽离，避免与编辑器视图及扩展选择器耦合。
 * @updated 2027-01-01T17:28:00+08:00
 */
import type { RefObject } from 'react';
import type { Draft } from '@shared/types';
import type { SessionCommandsHandle } from '../commands/menu';
import { hasNonPlanInput } from '../commands/model';
import type { ComposerEditorHandle } from '../editor';
import type { ComposerError } from './errors';
import { hasComposerInstruction } from './policy';

export interface UseComposerSubmitInput {
  input: ComposerEditorHandle | null;
  commandInput: {
    text: string;
    transient: boolean;
    resolve: (text: string) => { name: 'plan' | 'compact'; argument: string } | null;
    clear: () => void;
  };
  commands?: SessionCommandsHandle;
  canSendMessage: boolean;
  nativeConflict: boolean;
  pendingOperations: RefObject<number>;
  sendLock: RefObject<boolean>;
  planPending: boolean;
  planningNext: boolean;
  submitting: boolean;
  getDraft: () => Draft;
  cancelEnhancement: () => void;
  setError: (error: ComposerError | undefined) => void;
  onSend: (insertIntoRunId?: string) => Promise<void>;
  handleAdvisorSlashSubmit: (text: string) => boolean;
  handlePluginSlashSubmit: (
    text: string,
    ready: boolean,
    runSend: () => Promise<void>,
  ) => Promise<boolean>;
}

export function useComposerSubmit({
  input,
  commandInput,
  commands,
  canSendMessage,
  nativeConflict,
  pendingOperations,
  sendLock,
  planPending,
  planningNext,
  submitting,
  getDraft,
  cancelEnhancement,
  setError,
  onSend,
  handleAdvisorSlashSubmit,
  handlePluginSlashSubmit,
}: UseComposerSubmitInput) {
  return async function submit(insertIntoRunId?: string) {
    const text =
      input?.getSnapshot().text ?? (commandInput.transient ? commandInput.text : getDraft().text);
    const ready =
      canSendMessage && !nativeConflict && !pendingOperations.current && !sendLock.current;
    const runSend = async () => {
      sendLock.current = true;
      cancelEnhancement();
      setError(undefined);
      try {
        await onSend(insertIntoRunId);
      } catch (failure) {
        setError({ type: 'send', cause: failure });
      } finally {
        sendLock.current = false;
      }
    };
    if (handleAdvisorSlashSubmit(text) || (await handlePluginSlashSubmit(text, ready, runSend)))
      return;
    const command = commandInput.resolve(text);
    if (commandInput.transient || command || text !== getDraft().text) {
      if (command && commands && !planPending && !sendLock.current && !submitting) {
        cancelEnhancement();
        if (await commands.submit(command.argument, command.name)) commandInput.clear();
      }
      return;
    }
    const latest = getDraft();
    if (!ready || !hasComposerInstruction(latest) || (planningNext && hasNonPlanInput(latest)))
      return;
    await runSend();
  };
}
