/**
 * @file 判定已排队消息的实时插入兼容性并跟踪回执。
 * @implementation 含明确角色引用的消息必须另起运行，其余对照冻结配置和当前工具范围判定插入资格。
 * @updated 2027-01-02T00:57:40+08:00
 */
import { agentMentions } from '#shared/subagents/mentions.js';
import { isWorkspaceFreeScope, resolveRunScope, runScopeKey } from '#shared/run/scope.js';
import { AppError, type AppConfig, type Run } from '#shared/types.js';
import type { Runner, MessageQueue, PendingSessionMessage } from '#server/modules/runs/index.js';
import { resolveEffectiveModelRoute } from '#server/modules/providers/index.js';
import type { Store } from '#server/store.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import { queuedIntent } from '#server/modules/runs/index.js';
import type { SkillScope } from '#server/modules/skills/index.js';

export function createLiveInsertion({
  store,
  gateway,
  runner,
  messageQueue,
  skills,
  nativeExecution,
  queueChanged,
  wakeQueue,
}: {
  store: Pick<Store, 'get' | 'repos'>;
  gateway: Pick<GatewayService, 'effectiveConfig' | 'magpie'>;
  runner: Pick<Runner, 'insert' | 'canInsertNow' | 'hasLiveInputSlot'>;
  messageQueue: Pick<MessageQueue, 'beginLive' | 'dispatched' | 'confirmLive' | 'releaseLive'>;
  skills: SkillScope;
  nativeExecution: boolean;
  queueChanged(id: string): void;
  wakeQueue(): void;
}) {
  const { effectiveConfig, magpie } = gateway;
  function insertionMode(
    item: PendingSessionMessage,
    run: Run,
    current: AppConfig = effectiveConfig(),
  ) {
    if (run.sideChat || run.livePlan || run.channelRouteRevision) return undefined;
    const parsed = queuedIntent.safeParse(item.intent);
    if (
      !parsed.success ||
      parsed.data.channelRoute ||
      parsed.data.scheduleDispatch ||
      parsed.data.request.scheduleMeta
    )
      return undefined;
    const { request, model, scope, runScope, skillScope, executor = 'project-v1' } = parsed.data;
    const activeScope = resolveRunScope(run);
    if (runScope && runScopeKey(runScope) !== runScopeKey(activeScope)) return undefined;
    if (executor === 'native-v1' && !nativeExecution) return undefined;
    const binding = store.repos.interop.binding(run.sessionId);
    const external = binding && binding.engine !== 'claude';
    if (
      external &&
      (binding.engine !== 'codex' ||
        /^\s*\/(?:plan|default)(?:\s|$)/u.test(request.text) ||
        !binding.nativeSessionId ||
        !runScope ||
        runScopeKey(binding.scope) !== runScopeKey(activeScope) ||
        runner.canInsertNow?.(run.id) !== true)
    )
      return undefined;
    const liveRoute = external
      ? undefined
      : resolveEffectiveModelRoute(current, { model, magpieOrigin: magpie });
    if (liveRoute && !liveRoute.ok) return undefined;
    const compatible =
      Boolean(runner.insert) &&
      scope === run.inputScope &&
      executor === (run.executor ?? 'project-v1') &&
      model === run.config.model &&
      request.mode === run.mode &&
      request.memoryDisabled === run.memoryDisabled &&
      request.effort === run.config.effort &&
      request.codexAccess === run.config.codexAccess &&
      request.codexMode === run.config.codexMode &&
      request.codexEffort === run.config.codexEffort &&
      request.approvalMode === run.approvalMode &&
      request.maxSearchChargeFen === run.maxSearchChargeFen &&
      (external || liveRoute?.config.gateway === run.config.gateway) &&
      current.limitExecution === run.config.limitExecution &&
      current.maxTurns === run.config.maxTurns &&
      current.timeoutMs === run.config.timeoutMs &&
      !request.contextPaths.length &&
      !request.attachmentIds.length &&
      !request.extensionSelections.length &&
      !/^\s*[/!]/u.test(request.text);
    if (external) return compatible && !agentMentions(request.text).length ? 'live' : undefined;
    if (
      !compatible ||
      agentMentions(request.text).length ||
      runner.canInsertNow?.(run.id) === false
    )
      return 'priority';
    if (isWorkspaceFreeScope(activeScope)) return 'live';
    const session = store.get('sessions', run.sessionId);
    if (!skillScope) return 'priority';
    return skillScope ===
      skills.automatic(skills.context(activeScope.projectId, session, executor === 'native-v1'))
      ? 'live'
      : 'priority';
  }
  function insertionAction(item: PendingSessionMessage, run: Run, current?: AppConfig) {
    const mode = insertionMode(item, run, current);
    return mode === 'live' && runner.hasLiveInputSlot?.(run.id) === false ? undefined : mode;
  }
  async function insertLive(item: PendingSessionMessage, run: Run, priority: 'next' | 'now') {
    const intent = queuedIntent.parse(item.intent);
    if (intent.channelRoute || agentMentions(intent.request.text).length)
      throw new AppError('LIVE_INPUT_UNAVAILABLE', '该消息需要在下一轮独立运行。', 409);
    const { id: runId, sessionId } = run;
    messageQueue.beginLive(item, runId);
    try {
      if (!runner.insert)
        throw new AppError('LIVE_INPUT_UNAVAILABLE', '当前运行无法插入消息。', 409);
      await runner.insert(runId, {
        id: item.id,
        text: intent.request.text,
        priority,
        canDispatch: () => {
          const current = store.get('runs', runId);
          return (
            ['running', 'awaiting_permission'].includes(current.status) &&
            insertionMode(item, current) === 'live'
          );
        },
        dispatched() {
          messageQueue.dispatched(item, runId);
          queueChanged(sessionId);
        },
        confirmed() {
          messageQueue.confirmLive(item, runId);
          queueChanged(sessionId);
          wakeQueue();
        },
        released() {
          messageQueue.releaseLive(item, runId);
          queueChanged(sessionId);
        },
      });
    } catch (error) {
      messageQueue.releaseLive(item, runId);
      queueChanged(sessionId);
      if (
        store.repos.interop.binding(sessionId)?.engine === 'codex' &&
        !['running', 'awaiting_permission'].includes(store.get('runs', runId).status)
      )
        throw new AppError('LIVE_INPUT_UNAVAILABLE', '当前运行已停止，无法确认插入结果。', 409);
      throw error;
    }
    queueChanged(sessionId);
  }
  return { insertionMode, insertionAction, insertLive };
}

export type LiveInsertion = ReturnType<typeof createLiveInsertion>;
