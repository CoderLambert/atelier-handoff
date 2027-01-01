/**
 * @file 按当前项目和受控引擎创建会话并读取可用目标。
 * @implementation 按引擎独立探测与校验配置归属，在原会话事务内写入绑定和模型，异步后复核项目与工作树。
 * @updated 2027-01-01T03:19:21+08:00
 */
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import { AppError } from '#shared/errors.js';
import { runScopeKey } from '#shared/run/scope.js';
import { resolveSessionEngine } from '#shared/sessions/interop/index.js';
import type { InteropTarget, InteropCreate, InteropEngine } from '#shared/sessions/interop/http.js';
import { listHiddenSessionIds, requireConsumerWorkspace } from '#server/modules/runs/index.js';
import type { SessionLifecycle, SessionOperations } from '#server/modules/sessions/index.js';
import type { TerminalManager } from '#server/modules/terminal/index.js';
import type { PluginLifecycleService } from '#server/modules/plugins/index.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import type { Store } from '#server/store.js';
import { unavailable, type InteropRuntime } from './service.js';

interface SessionPorts {
  store: Store;
  lifecycle: Pick<SessionLifecycle, 'create'>;
  operations: Pick<SessionOperations, 'assertAvailable'>;
  interop: InteropRuntime;
  worktrees: Pick<DevelopmentWorktrees, 'resolveSession'>;
  terminals: Pick<TerminalManager, 'capabilities'>;
  pluginLifecycle: Pick<PluginLifecycleService, 'isEnabled'>;
  gateway: Pick<GatewayService, 'effectiveConfig'>;
  nativeExecution: boolean;
  isShuttingDown(): boolean;
}

function stale(): never {
  throw new AppError('ENGINE_SCOPE_CHANGED', '会话引擎或工作区已变化。', 409);
}

export function interopSessions(deps: SessionPorts) {
  const { store, interop } = deps;
  function project(id: string) {
    if (deps.isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
    const project = store.get('projects', id);
    if (!project.available || id === channelAssistantProjectId) stale();
    return project;
  }
  function target(projectId: string, sessionId: string): InteropTarget {
    deps.operations.assertAvailable(sessionId);
    const session = store.get('sessions', sessionId);
    if (session.status !== 'active' || listHiddenSessionIds(store).has(sessionId)) stale();
    const scope = requireConsumerWorkspace(store, sessionId, projectId);
    const binding = store.interop.binding(sessionId);
    const selected = resolveSessionEngine(
      Object.hasOwn(session, 'engine') ? session : (binding ?? session),
    );
    if (
      !selected.available ||
      (!binding && selected.engine !== 'claude') ||
      (binding &&
        (binding.engine !== selected.engine || runScopeKey(scope) !== runScopeKey(binding.scope)))
    )
      stale();
    return { sessionId, engine: selected.engine, generation: binding?.generation ?? 0, scope };
  }
  async function inspect(projectId: string, sessionId: string | undefined, signal: AbortSignal) {
    const { path } = project(projectId);
    const selected = sessionId ? target(projectId, sessionId) : undefined;
    const cwd = selected
      ? await deps.worktrees.resolveSession(
          store.get('sessions', selected.sessionId),
          selected.scope,
        )
      : path;
    const terminal =
      deps.terminals.capabilities().supported &&
      deps.pluginLifecycle.isEnabled('atelier.terminal', projectId);
    const root = !selected?.scope.worktreeId;
    const [codex, acp] = await Promise.all([
      selected?.engine === 'codex' &&
      interop.profileId &&
      store.interop.binding(selected.sessionId)?.profileId !== interop.profileId
        ? unavailable('codex', 'profile_changed')
        : interop.inspect(cwd, signal, terminal, root),
      selected?.engine === 'acp' &&
      interop.acpProfileId &&
      store.interop.binding(selected.sessionId)?.profileId !== interop.acpProfileId
        ? unavailable('acp', 'profile_changed')
        : interop.inspectAcp(signal, root),
    ]);
    signal.throwIfAborted();
    if (project(projectId).path !== path) stale();
    const latest = sessionId ? target(projectId, sessionId) : undefined;
    if (
      selected &&
      (!latest ||
        selected.engine !== latest.engine ||
        runScopeKey(selected.scope) !== runScopeKey(latest.scope))
    )
      stale();
    const claude: InteropEngine = {
      engine: 'claude',
      available: true,
      models: [deps.gateway.effectiveConfig().model],
      capabilities: { resume: true, steer: true, approvals: true, mcp: [] },
      nativePolicy: 'claude',
      tools: [],
      approvalModes: [
        'readonly',
        'approval',
        'auto_edits',
        ...(deps.nativeExecution ? ['trusted' as const] : []),
      ],
    };
    return { engines: [claude, codex, acp], target: latest };
  }
  async function create(input: InteropCreate, signal: AbortSignal) {
    const { projectId, engine, draftId } = input;
    const { path } = project(projectId);
    const external = engine !== 'claude';
    const profileId = engine === 'acp' ? interop.acpProfileId : interop.profileId;
    const choice = external
      ? (await inspect(projectId, undefined, signal)).engines.find((e) => e.engine === engine)
      : undefined;
    const model = input.model ?? choice?.models[0];
    if (external && (!choice?.available || !model || !choice.models.includes(model)))
      throw new AppError('ENGINE_UNAVAILABLE', '该引擎或模型不可用。', 409);
    const session = await deps.lifecycle.create(
      { projectId, draftId, ...(external && { memoryDisabled: true }) },
      (created) => {
        signal.throwIfAborted();
        if (project(projectId).path !== path) stale();
        if (
          external &&
          !store.interop.createBinding({
            engine,
            profileId,
            sessionId: created.id,
            scope: requireConsumerWorkspace(store, created.id, projectId),
            generation: 0,
            nativeSessionId: null,
          })
        )
          stale();
        if (external || model)
          store.update('sessions', created.id, {
            draft: {
              ...created.draft,
              model,
              ...(external && { mode: 'readonly', executionPreference: 'project-v1' }),
            },
          });
      },
    );
    const current = target(projectId, session.id);
    const saved = store.get('sessions', session.id);
    if (
      current.engine !== engine ||
      (model && saved.draft.model !== model) ||
      (external && store.interop.binding(session.id)?.profileId !== profileId)
    )
      throw new AppError('IDEMPOTENCY_CONFLICT', '草稿编号已被使用。', 409);
    return { target: current };
  }
  return { inspect, create };
}
