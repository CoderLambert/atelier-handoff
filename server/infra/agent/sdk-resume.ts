/**
 * @file 判断当前运行能否续接已保存的 SDK 对话及定位可恢复的已完成分支锚点。
 * @implementation 以宿主确认的托管网关身份计算兼容键，用消息锚点验证旧键与分叉来源，并为中断后的原生 `/compact` 检索最近兼容已完成锚点。
 * @updated 2026-12-08T13:48:00+08:00
 */
import { workspaceFreeToolPolicy } from '#shared/run/tool-policy.js';
import { resolveRunScope, runScopeKey } from '#shared/run/scope.js';
import { AppError, type Message, type Run, type Session } from '#shared/types.js';
import { fingerprint } from '../attachments/files.js';
import type { SessionSnapshotRepository } from '#server/modules/sessions/session-snapshot-repository.js';
import type { Store } from '#server/store.js';

type Recovery = ReturnType<SessionSnapshotRepository['readRecovery']>;
type ResumeStore = Pick<Store, 'get' | 'readTransaction' | 'sessionSnapshots'>;
type Compatibility = Pick<
  Run,
  | 'projectId'
  | 'runScope'
  | 'config'
  | 'executor'
  | 'agent'
  | 'sideChat'
  | 'workspaceFreeToolPolicy'
  | 'channelRouteRevision'
>;

function managedLoopback(run: Compatibility): boolean {
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/u.exec(run.config.gateway)?.[1];
  return run.config.managedGateway === true && port !== undefined && Number(port) <= 65535;
}

function compatibilityPayload(run: Compatibility, managed: boolean, includeScope: boolean) {
  return {
    recoveryIdentity: managed ? 2 : 1,
    ...(includeScope ? { scopeKey: runScopeKey(resolveRunScope(run)) } : {}),
    ...(resolveRunScope(run).kind === 'workspace_free' &&
    workspaceFreeToolPolicy(run) === 'text_only'
      ? { workspaceFreeToolPolicy: 'text_only', route: run.channelRouteRevision }
      : {}),
    gateway: managed ? 'atelier-managed-shunt' : run.config.gateway,
    executor: run.executor === 'native-v1' ? 'native-v1' : 'project-v1',
    ...(run.agent ? { agentRevisionId: run.agent.revisionId } : {}),
    ...(run.sideChat && {
      sideRoute: run.sideChat.routeKey,
      discussion: run.sideChat.mode === 'discussion',
    }),
  };
}

function compatibilityKey(run: Compatibility, managed = false, includeScope = true): string {
  return fingerprint(JSON.stringify(compatibilityPayload(run, managed, includeScope)));
}

function legacyRunMatches(
  previous: Run | undefined,
  run: Run,
  oldKey: string,
  managed: boolean,
): boolean {
  if (!previous) return false;
  const previousScope = runScopeKey(resolveRunScope(previous));
  const currentScope = runScopeKey(resolveRunScope(run));
  if (
    previousScope !== currentScope ||
    previous.projectId !== run.projectId ||
    previous.status !== 'completed' ||
    previous.mode !== run.mode
  )
    return false;
  if (managed) {
    return (
      managedLoopback(previous) &&
      (compatibilityKey(previous, false, true) === oldKey ||
        compatibilityKey(previous, false, false) === oldKey) &&
      compatibilityKey(previous, true, true) === compatibilityKey(run, true, true)
    );
  }
  return (
    compatibilityKey(previous, false, false) === oldKey &&
    compatibilityKey(previous, false, true) === compatibilityKey(run, false, true)
  );
}

function hasLegacyAnchor(
  store: ResumeStore,
  session: Session,
  run: Run,
  recovery: Recovery,
  managed: boolean,
) {
  const key = session.sdkConfigKey;
  if (!key) return false;
  const matchesAnchor = (message: Message) =>
    message.forkAnchor?.sdkSessionId === session.sdkSessionId &&
    message.forkAnchor?.configKey === key;
  const anchor = recovery.messages.findLast(matchesAnchor);
  if (anchor)
    return legacyRunMatches(
      recovery.runs.find(({ id }) => id === anchor.runId),
      run,
      key,
      managed,
    );
  if (!session.fork) return false;
  // A newly forked transcript has its own SDK ID. Its original message is the durable source
  // of the compatibility key inherited when the fork was created.
  try {
    const source = store.get('messages', session.fork.sourceMessageId);
    if (source.sessionId !== session.fork.sourceSessionId || source.forkAnchor?.configKey !== key)
      return false;
    const previous = store.get('runs', source.runId);
    return previous.sessionId === source.sessionId && legacyRunMatches(previous, run, key, managed);
  } catch (error) {
    if (error instanceof AppError && error.code === 'NOT_FOUND') return false;
    throw error;
  }
}

function isModeCompatible(previousMode: Run['mode'] | undefined, currentMode: Run['mode']) {
  return previousMode === currentMode || (previousMode === 'readonly' && currentMode === 'edit');
}

function isPermissionUpgradeKey(
  previousKey: string | undefined,
  run: Run,
  managed: boolean,
): boolean {
  if (!previousKey) return false;
  // Upgrading from controlled project-v1 to native-v1 strictly expands trust within the same scope.
  if (run.executor === 'native-v1' && !run.agent) {
    const controlledKey = compatibilityKey({ ...run, executor: 'project-v1' }, managed);
    if (previousKey === controlledKey) return true;
  }
  return false;
}

function findCompatibleForkAnchor(
  run: Run,
  recovery: Recovery,
  configKey: string,
  managed: boolean,
) {
  for (let index = recovery.messages.length - 1; index >= 0; index -= 1) {
    const message = recovery.messages[index];
    const anchor = message?.forkAnchor;
    if (!anchor) continue;
    const anchorRun = recovery.runs.find(({ id }) => id === message.runId);
    if (
      !anchorRun ||
      anchorRun.status !== 'completed' ||
      !isModeCompatible(anchorRun.mode, run.mode)
    )
      continue;
    if (
      anchor.configKey &&
      (anchor.configKey === configKey ||
        isPermissionUpgradeKey(anchor.configKey, run, managed) ||
        legacyRunMatches(anchorRun, run, anchor.configKey, managed))
    )
      return anchor;
  }
  return undefined;
}

export function findLatestCompletedForkAnchor(snapshot: {
  messages: readonly Message[];
  runs: readonly Run[];
}) {
  for (let index = snapshot.messages.length - 1; index >= 0; index -= 1) {
    const message = snapshot.messages[index];
    const anchor = message?.forkAnchor;
    if (!anchor) continue;
    const anchorRun = snapshot.runs.find(({ id }) => id === message.runId);
    if (anchorRun?.status === 'completed') return { anchor, run: anchorRun };
  }
  return undefined;
}

export function prepareSdkResume(store: ResumeStore, session: Session, run: Run) {
  const managed =
    managedLoopback(run) && run.config.gateway === process.env.ATELIER_MANAGED_GATEWAY;
  const configKey = compatibilityKey(run, managed);
  const canResume = Boolean(session.sdkSessionId) && isModeCompatible(session.sdkMode, run.mode);
  if (
    canResume &&
    (session.sdkConfigKey === configKey ||
      isPermissionUpgradeKey(session.sdkConfigKey, run, managed))
  )
    return { configKey, resumeExisting: true };

  return store.readTransaction(() => {
    const recovery = store.sessionSnapshots.readRecovery(session.id);
    if (canResume && hasLegacyAnchor(store, session, run, recovery, managed))
      return { configKey, resumeExisting: true };
    const recoveryForkAnchor =
      !session.sdkConfigKey || run.purpose === 'compact'
        ? findCompatibleForkAnchor(run, recovery, configKey, managed)
        : undefined;
    return {
      configKey,
      resumeExisting: false,
      recovery,
      compactAnchor: run.purpose === 'compact' ? recoveryForkAnchor : undefined,
      recoveryForkAnchor,
    };
  });
}
