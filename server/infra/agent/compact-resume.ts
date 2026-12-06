/**
 * @file 解析运行前的原生 SDK 续接状态、恢复上下文，并为中断后的 `/compact` 从已完成锚点派生干净分支。
 * @implementation 普通运行沿用既有续接判断与恢复摘要；`/compact` 严格走 Claude CLI 原生压缩：优先直接续接，中断失去 sdkConfigKey 时通过注入的原生 forkSession 能力从最后已完成消息锚点切出干净 transcript，无可用原生上下文时以 COMPACT_UNAVAILABLE 拒绝。
 * @updated 2026-12-05T02:16:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError, type Run, type Session } from '#shared/types.js';
import {
  prepareRunSdkResume,
  type PlanProposalSdk,
} from '#server/modules/runs/plan/proposal-sdk.js';
import type { Store } from '#server/store.js';
import { recentConversationContext, sessionRecoveryContext } from './session-checkpoint.js';

export type CompactForkTranscript = (input: {
  projectPath: string;
  directory: string;
  targetDirectory?: string;
  sourceSessionId: string;
  upToMessageId: string;
  title: string;
}) => Promise<string>;

export interface CompletedTurnAnchor {
  promptMessageId?: string;
  assistantId: string;
  assistantAnchor?: string;
}

export function recordTurnAnchor(
  turns: CompletedTurnAnchor[],
  anchor: string | undefined,
  ownerId?: string,
) {
  const target = ownerId ? turns.find((entry) => entry.assistantId === ownerId) : turns.at(-1);
  if (target) target.assistantAnchor = anchor;
}

export function saveCompletedRunAnchors({
  store,
  run,
  sdkSessionId,
  configKey,
  promptMessageId,
  assistantId,
  assistantAnchor,
  turns,
}: {
  store: Store;
  run: Run;
  sdkSessionId: string;
  configKey: string;
  promptMessageId?: string;
  assistantId?: string;
  assistantAnchor?: string;
  turns?: ReadonlyArray<CompletedTurnAnchor>;
}) {
  const saveAnchor = (id: string, messageId: string) =>
    store.update('messages', id, { forkAnchor: { sdkSessionId, messageId, configKey } });
  const entries = turns ?? (assistantId ? [{ promptMessageId, assistantId, assistantAnchor }] : []);
  for (const entry of entries) {
    if (entry.promptMessageId && run.purpose !== 'compact')
      saveAnchor(entry.promptMessageId, entry.promptMessageId);
    if (entry.assistantAnchor && store.get('messages', entry.assistantId).text.trim())
      saveAnchor(entry.assistantId, entry.assistantAnchor);
  }
}

export async function resolveRunSdkResume({
  store,
  session,
  run,
  proposal,
  workingDirectory,
  sdkDirectory,
  forkTranscript,
}: {
  store: Store;
  session: Session;
  run: Run;
  proposal?: boolean | Pick<PlanProposalSdk, 'prepare' | 'forkContext' | 'dispose'>;
  workingDirectory: string;
  sdkDirectory: string;
  forkTranscript?: CompactForkTranscript;
}) {
  const planSdk = typeof proposal === 'object' ? proposal : undefined;
  let privateDirectory: string | undefined;
  try {
    privateDirectory = await planSdk?.prepare();
    const prepared = prepareRunSdkResume(store, session, run);
    if (run.purpose !== 'compact') {
      if (planSdk && prepared.planContextAnchor && forkTranscript) {
        const planSessionId = await planSdk.forkContext(
          sdkDirectory,
          prepared.planContextAnchor,
          session.title.trim() || 'Plan',
          forkTranscript,
        );
        if (planSessionId) {
          return {
            configKey: prepared.configKey,
            resumeExisting: true,
            recovery: prepared.recovery,
            checkpoint: '',
            historyContext: '',
            sdkSessionId: planSessionId,
            privateDirectory,
            startupError: undefined as AppError | undefined,
          };
        }
      }
      const recoveryAnchor =
        !proposal && !run.sideChat && !run.purpose && !prepared.resumeExisting
          ? prepared.recoveryForkAnchor
          : undefined;
      if (recoveryAnchor && forkTranscript) {
        try {
          const forkedSessionId = await forkTranscript({
            projectPath: workingDirectory,
            directory: sdkDirectory,
            sourceSessionId: recoveryAnchor.sdkSessionId,
            upToMessageId: recoveryAnchor.messageId,
            title: session.title.trim() || 'Session recovery',
          });
          store.event(run.id, session.id, 'sdk.notice', {
            type: 'resume_fork_recovered',
            sourceSessionId: recoveryAnchor.sdkSessionId,
            forkedSessionId,
          });
          const interruptedNotice =
            '上一轮运行曾被停止或中断，本次已从最近已完成轮次无损恢复原生会话上下文。若中断前曾发生文件修改，请先核对当前工作区状态再继续。';
          return {
            configKey: prepared.configKey,
            resumeExisting: true,
            recovery: undefined,
            checkpoint: interruptedNotice,
            historyContext: '',
            sdkSessionId: forkedSessionId,
            privateDirectory,
            startupError: undefined as AppError | undefined,
          };
        } catch {
          // Fall back to bounded text checkpoint when the native transcript cannot be forked.
        }
      }
      const inherited = session.inheritedMessages ?? [];
      const checkpoint = prepared.recovery
        ? sessionRecoveryContext(run, prepared.recovery, inherited)
        : '';
      const historyContext = prepared.recovery
        ? recentConversationContext(
            run,
            prepared.recovery.messages,
            inherited,
            prepared.recovery.runs,
          )
        : '';
      if (!proposal && session.sdkSessionId && !prepared.resumeExisting)
        store.event(run.id, session.id, 'sdk.context_restarted', {
          reason: '本轮权限、模型或扩展范围变化，保留应用历史并新建 SDK 上下文。',
        });
      return {
        configKey: prepared.configKey,
        resumeExisting: prepared.resumeExisting,
        recovery: prepared.recovery,
        checkpoint,
        historyContext,
        sdkSessionId: (prepared.resumeExisting && session.sdkSessionId) || randomUUID(),
        privateDirectory,
        startupError: undefined as AppError | undefined,
      };
    }
    if (prepared.resumeExisting && session.sdkSessionId) {
      return {
        configKey: prepared.configKey,
        resumeExisting: true,
        recovery: undefined,
        checkpoint: '',
        historyContext: '',
        sdkSessionId: session.sdkSessionId,
        privateDirectory,
        startupError: undefined as AppError | undefined,
      };
    }
    const anchor = prepared.compactAnchor;
    if (!anchor || !forkTranscript) {
      return {
        configKey: prepared.configKey,
        resumeExisting: false,
        recovery: undefined,
        checkpoint: '',
        historyContext: '',
        sdkSessionId: randomUUID(),
        privateDirectory,
        startupError: new AppError('COMPACT_UNAVAILABLE', '当前会话没有可压缩的原生上下文。', 409),
      };
    }
    try {
      const forkedSessionId = await forkTranscript({
        projectPath: workingDirectory,
        directory: sdkDirectory,
        sourceSessionId: anchor.sdkSessionId,
        upToMessageId: anchor.messageId,
        title: session.title.trim() || 'Compact recovery',
      });
      store.event(run.id, session.id, 'sdk.notice', {
        type: 'compact_fork_recovered',
        sourceSessionId: anchor.sdkSessionId,
        forkedSessionId,
      });
      return {
        configKey: prepared.configKey,
        resumeExisting: true,
        recovery: undefined,
        checkpoint: '',
        historyContext: '',
        sdkSessionId: forkedSessionId,
        privateDirectory,
        startupError: undefined as AppError | undefined,
      };
    } catch {
      return {
        configKey: prepared.configKey,
        resumeExisting: false,
        recovery: undefined,
        checkpoint: '',
        historyContext: '',
        sdkSessionId: randomUUID(),
        privateDirectory,
        startupError: new AppError(
          'COMPACT_UNAVAILABLE',
          '无法从原生会话记录恢复上下文，无法执行 /compact。',
          409,
        ),
      };
    }
  } catch (error) {
    await planSdk?.dispose().catch(() => undefined);
    throw error;
  }
}
