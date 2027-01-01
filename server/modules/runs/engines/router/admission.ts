/**
 * @file 约束受控外部会话提交前的执行范围与模型选择。
 * @implementation 在绑定原生线程前校验只读引擎文本和范围，不继承 Claude 提示、自动加载扩展、凭据或网关路由，排队时保留配置和范围指纹。
 * @updated 2027-01-01T21:00:37+08:00
 */
import { acceptsText } from '#shared/sessions/interop/text-policy.js';
import { runScopeKey, type RunScope } from '#shared/run/scope.js';
import type { Session, AppConfig } from '#shared/types.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import type { Store } from '#server/store.js';
import type { SessionMessageInput } from '#server/modules/runs/message-input.js';
import { prepareRunScope } from '#server/modules/runs/prepare-run-scope.js';
import { stale, unsupported } from './selection.js';
import type { Binding } from './types.js';

export function codexInput(
  repo: Store['interop'],
  sessionId: string,
  input: SessionMessageInput,
): SessionMessageInput {
  const prefix = /^\s*\/(plan|default)(?:\s+|$)/u.exec(input.text);
  if (!prefix || repo.binding(sessionId)?.engine !== 'codex') return input;
  const mode = prefix[1] === 'plan' ? 'plan' : 'default';
  if (!input.text.slice(prefix[0].length).trim() || (input.codexMode && input.codexMode !== mode))
    unsupported();
  return { ...input, codexMode: mode };
}

export function prepareEngineScope(
  repo: Store['interop'],
  restricted: boolean,
  options: Parameters<typeof prepareRunScope>[0],
) {
  const { session, request, runScope, executor, retryOf } = options;
  const binding = repo.binding(session.id);
  if (request.codexMode && binding?.engine !== 'codex') unsupported();
  if (request.codexAccess || request.codexEffort) {
    if (
      binding?.engine !== 'codex' ||
      request.approvalMode ||
      request.permissionTier ||
      request.effort ||
      (request.codexAccess &&
        request.mode !== (request.codexAccess === 'read-only' ? 'readonly' : 'edit'))
    )
      unsupported();
  }
  if (!binding || binding.engine === 'claude')
    return { ...prepareRunScope(options), external: false };
  return {
    ...externalScope(
      binding,
      session,
      request,
      runScope,
      repo,
      restricted || Boolean(retryOf) || executor === 'native-v1',
    ),
    external: true,
  };
}

function externalScope(
  binding: Binding,
  session: Session,
  request: SessionMessageInput,
  runScope: RunScope,
  repo: Store['interop'],
  restricted: boolean,
): ReturnType<typeof prepareRunScope> {
  if (
    restricted ||
    ((binding.engine === 'pi' || binding.engine === 'opencode') &&
      (request.mode !== 'readonly' ||
        runScope.kind !== 'workspace' ||
        runScope.worktreeId ||
        !acceptsText(binding.engine, request.text))) ||
    request.approvalMode ||
    request.executionPreference === 'native-v1' ||
    request.purpose ||
    request.scheduleMeta ||
    request.advisorId ||
    request.extensionSelections.length ||
    request.slashSelectionId ||
    request.attachmentIds.length ||
    request.contextPaths.length ||
    session.agentRevisionId ||
    session.sdkSessionId ||
    session.fork ||
    session.inheritedMessages?.length ||
    runScope.kind !== 'workspace' ||
    session.projectId !== runScope.projectId ||
    runScopeKey(binding.scope) !== runScopeKey(runScope)
  )
    unsupported();
  const resolve = () => {
    const current = repo.binding(session.id);
    if (
      !current ||
      current.engine !== binding.engine ||
      current.profileId !== binding.profileId ||
      runScopeKey(current.scope) !== runScopeKey(runScope)
    )
      stale();
    return {
      scope: fingerprint(
        JSON.stringify([binding.engine, binding.profileId, runScopeKey(runScope)]),
      ),
      skills: [],
      browserRevision: undefined,
    };
  };
  return {
    revision: undefined,
    capabilities: undefined,
    bundle: null,
    effectiveMode: request.mode,
    resolvedAdvisor: undefined,
    resolvedInput: request.text,
    initialScope: resolve,
    recheckScope: resolve,
  };
}
export function externalConfig(defaults: AppConfig, model: string): AppConfig {
  const { limitExecution, maxTurns, timeoutMs } = defaults;
  return { gateway: '', model, limitExecution, maxTurns, timeoutMs };
}
