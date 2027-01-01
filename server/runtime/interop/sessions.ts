/**
 * @file 按当前项目和受控引擎创建会话并读取可用目标。
 * @implementation 按注册表核对配置和模型，校验原生分叉代次，在事务内绑定身份并复核归属。
 * @updated 2027-01-01T20:57:22+08:00
 */
import type { CodexForkInput } from '#shared/sessions/interop/codex.js';
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import { localEngineIds } from '#shared/sessions/interop/local.js';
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
  async function inspect(
    projectId: string,
    sessionId: string | undefined,
    signal: AbortSignal,
    only?: InteropCreate['engine'],
  ) {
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
    const external = await Promise.all(
      localEngineIds
        .filter((id) => !only || id === only)
        .map((engine) => {
          const profile = interop.profileFor(engine);
          if (
            selected?.engine === engine &&
            profile &&
            store.interop.binding(selected.sessionId)?.profileId !== profile
          )
            return Promise.resolve(unavailable(engine, 'profile_changed'));
          if (engine === 'codex') return interop.inspect(cwd, signal, terminal, root);
          if (engine === 'acp') return interop.inspectAcp(signal, root);
          return interop.inspectText(engine, signal, root);
        }),
    );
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
    return { engines: [claude, ...external], target: latest };
  }
  async function create(input: InteropCreate, signal: AbortSignal) {
    const { projectId, engine, draftId } = input;
    const { path } = project(projectId);
    const external = engine !== 'claude';
    const profileId = external ? interop.profileFor(engine) : undefined;
    const choice = external
      ? (await inspect(projectId, undefined, signal, engine)).engines.find(
          (e) => e.engine === engine,
        )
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
  type Action = 'fork' | 'usage' | 'skills' | 'extensions';
  const pendingForks = new Set<string>();
  async function command(
    sessionId: string,
    action: Action,
    signal: AbortSignal,
    input?: CodexForkInput,
  ) {
    if (action !== 'fork') return runCommand(sessionId, action, signal);
    if (pendingForks.has(sessionId)) throw new AppError('ENGINE_BUSY', '分支正在创建中。', 409);
    pendingForks.add(sessionId);
    try {
      return await runCommand(sessionId, action, signal, input);
    } finally {
      pendingForks.delete(sessionId);
    }
  }
  async function runCommand(
    sessionId: string,
    action: Action,
    signal: AbortSignal,
    input?: CodexForkInput,
  ) {
    const source = store.get('sessions', sessionId);
    const projectId = source.projectId;
    const binding = store.interop.binding(sessionId);
    if (
      !projectId ||
      binding?.engine !== 'codex' ||
      !binding.profileId ||
      binding.profileId !== interop.profileId
    )
      stale();
    const { path } = project(projectId);
    const verify = () => {
      const current = target(projectId, sessionId);
      const live = store.interop.binding(sessionId);
      if (
        current.engine !== 'codex' ||
        current.generation !== binding.generation ||
        live?.profileId !== binding.profileId ||
        live?.nativeSessionId !== binding.nativeSessionId ||
        project(projectId).path !== path ||
        runScopeKey(current.scope) !== runScopeKey(binding.scope)
      )
        stale();
      if (
        action === 'fork' &&
        (current.scope.worktreeId ||
          !binding.nativeSessionId ||
          store.repos.runs.hasActiveBySession(sessionId))
      )
        throw new AppError(
          'CODEX_FORK_UNAVAILABLE',
          '请在项目根目录的会话完成回复后创建分支。',
          409,
        );
      return current;
    };
    const before = verify();
    if (interop.trustedRoot && (before.scope.worktreeId || path !== interop.trustedRoot)) stale();
    const cwd = await deps.worktrees.resolveSession(source, before.scope);
    verify();
    const result = await interop.command(cwd, binding.nativeSessionId, action, signal);
    verify();
    if (action === 'extensions') return { extensions: result.extensions };
    if (action === 'skills') return { skills: result.skills ?? [] };
    if (action === 'usage')
      return {
        usage: result.usage,
        lifetimeTokens: result.lifetimeTokens,
        activeDays: result.activeDays,
      };
    const nativeSessionId = result.threadId;
    if (!nativeSessionId || nativeSessionId === binding.nativeSessionId) stale();
    const fork = await deps.lifecycle.create({ projectId, memoryDisabled: true }, (created) => {
      signal.throwIfAborted();
      verify();
      const scope = requireConsumerWorkspace(store, created.id, projectId);
      if (
        runScopeKey(scope) !== runScopeKey(binding.scope) ||
        !store.interop.createBinding({
          sessionId: created.id,
          engine: 'codex',
          profileId: binding.profileId,
          nativeSessionId,
          scope,
          generation: 0,
        })
      )
        stale();
      store.update('sessions', created.id, {
        draft: {
          ...created.draft,
          model: source.draft.model,
          text: input?.question ?? '',
          codexOrigin: { sessionId, side: input?.side ?? false },
          mode: 'readonly',
          executionPreference: 'project-v1',
        },
      });
    });
    return { sessionId: fork.id };
  }
  return { inspect, create, command };
}
