/**
 * @file 将普通主运行的团队工具接到私有快照、角色授权与 SDK 执行器。
 * @implementation 复核活动父运行和工作区身份，沿用本轮执行时限，并在等待正常结算后记录回执领取。
 * @updated 2027-01-02T16:10:00+08:00
 */
import type { HookCallback } from '@anthropic-ai/claude-agent-sdk';
import { AppError, type Run } from '#shared/types.js';
import { createTeamRoleService, type TeamRoleInput } from '#server/modules/subagents/index.js';
import type { TeamToolHost } from '../mcp-tools/team-types.js';
import type { AgentRunContext } from '../runner/types.js';
import { createTeamExecutor, teamSubagentId } from './executor.js';
import { eligibleTeamRun, teamDenied } from './host-policy.js';
import { createTeamPersistence, teamWorkspaceIdentity } from './persistence.js';
import { TeamScheduler } from './scheduler.js';
import type { TeamSpawn, TeamTask } from './scheduler-types.js';

type ParentTeamOptions = {
  ctx: AgentRunContext;
  run: Run;
  projectId: string;
  workingDirectory: string;
  sdkSessionId: string;
  signal: AbortSignal;
  toolSignal(): AbortSignal;
  verifyTool(): void;
  getEnv(): NodeJS.ProcessEnv | undefined;
  allowed(capability: 'read' | 'search' | 'write'): boolean;
};

const taskReceipt = (task: TeamTask): string =>
  JSON.stringify([task.turn, task.attempt, task.status, task.messages.length]);

type TeamHost = {
  tools: TeamToolHost;
  stopHook: HookCallback;
  stopFromWorkbench(id: string): boolean;
  incomplete(): string | undefined;
  close(): Promise<void>;
};

export function createParentTeam(options: ParentTeamOptions): TeamHost | undefined {
  const { ctx, run, projectId, workingDirectory, sdkSessionId, signal, allowed } = options;
  const { store } = ctx;
  if (!eligibleTeamRun(store, run, projectId) || !allowed('read')) return undefined;
  const projectPath = store.get('projects', projectId).path;
  let workspaceIdentity: string | undefined;
  const boundWorkspace = () => (workspaceIdentity ??= teamWorkspaceIdentity(workingDirectory));
  const roles = createTeamRoleService({
    store,
    resolveProjectRoot: (id) => store.get('projects', id).path,
    listProfiles: ctx.listProfiles ?? (() => []),
  });
  const knownRoles = new Map<string, NonNullable<TeamSpawn['role']>>();
  const latest = new Map<string, string>();
  const collected = new Map<string, string>();
  let scheduler: TeamScheduler | undefined;
  let reminded = false;

  function verifyParent(): Run {
    signal.throwIfAborted();
    const current = store.get('runs', run.id);
    const project = store.get('projects', projectId);
    if (
      current.sessionId !== run.sessionId ||
      current.workspacePath !== run.workspacePath ||
      (current.status !== 'running' && current.status !== 'awaiting_permission') ||
      !eligibleTeamRun(store, current, projectId) ||
      !project.available ||
      project.path !== projectPath ||
      !allowed('read')
    )
      teamDenied();
    return current;
  }

  function verifyTool(): Run {
    options.verifyTool();
    if (workspaceIdentity && teamWorkspaceIdentity(workingDirectory) !== workspaceIdentity)
      teamDenied();
    return verifyParent();
  }

  async function verifyWorkspace(): Promise<void> {
    if (run.workspacePath) await ctx.verifyWorkspace?.(run);
    if (teamWorkspaceIdentity(workingDirectory) !== boundWorkspace()) teamDenied();
    verifyParent();
  }

  function canWrite(): boolean {
    return verifyParent().mode === 'edit' && allowed('write');
  }

  function allowedTools(): string[] {
    const current = verifyParent();
    return [
      'Read',
      'Glob',
      ...(allowed('search') ? ['Grep'] : []),
      ...(current.mode === 'edit' && allowed('write') ? ['Write', 'Edit'] : []),
    ];
  }

  const roleContext = (scope: AbortSignal) => ({
    projectId,
    mode: verifyParent().mode,
    workingDirectory,
    parentTools: allowedTools(),
    signal: scope,
  });

  async function loadRole(task: TeamTask) {
    if (!task.role || !task.readOnly) return teamDenied();
    return roles.loadGrantedRole(roleContext(signal), task.role);
  }

  function getScheduler(): TeamScheduler {
    if (scheduler) return scheduler;
    const env = options.getEnv();
    if (!env) return teamDenied();
    const persistence = createTeamPersistence(
      store.directory,
      projectId,
      run.sessionId,
      boundWorkspace(),
    );
    scheduler = new TeamScheduler({
      restored: persistence.restore(),
      onChange(task) {
        persistence.save(task);
        if (scheduler) latest.set(task.id, taskReceipt(task));
      },
      archiveClosed: persistence.archive,
      readArchived: persistence.readArchived,
      signal,
      attemptTimeoutMs: run.config.limitExecution ? run.config.timeoutMs : null,
      run: createTeamExecutor({
        run,
        workingDirectory,
        workspaceIdentity: boundWorkspace(),
        store,
        runtimeAdapter: ctx.runtimeAdapter,
        env,
        permissions: ctx.permissions,
        writes: ctx.writes,
        verifyCurrent: verifyParent,
        verifyWorkspace,
        allowedTools,
        loadRole,
        modelCatalog: ctx.teamModelCatalog,
        cleanError: ctx.cleanError,
      }),
    });
    return scheduler;
  }

  const tools: TeamToolHost = {
    async spawn(input, roleSlug) {
      verifyTool();
      await verifyWorkspace();
      verifyTool();
      if (!input.readOnly && (!canWrite() || !input.writes?.length)) return teamDenied();
      const role = roleSlug ? knownRoles.get(roleSlug) : input.role;
      if (roleSlug && !role)
        throw new AppError('TEAM_ROLE_UNKNOWN', '请先列出当前项目角色并核对授权版本。', 409);
      const task = role ? { ...input, role } : input;
      if (role) {
        if (!task.readOnly) return teamDenied();
        await roles.loadGrantedRole(roleContext(options.toolSignal()), role);
        verifyTool();
      }
      const saved = getScheduler().spawn(task);
      latest.set(saved.id, taskReceipt(saved));
      return saved;
    },
    list() {
      verifyTool();
      return getScheduler().list();
    },
    async wait(ids, scope) {
      verifyTool();
      const result = await getScheduler().wait(
        ids ?? [...latest.keys()],
        scope ?? options.toolSignal(),
      );
      verifyTool();
      for (const task of result) collected.set(task.id, taskReceipt(task));
      return result;
    },
    send(id, message) {
      verifyTool();
      const team = getScheduler();
      const task = team.list().find((item) => item.id === id);
      if (task && !task.readOnly && !canWrite()) return teamDenied();
      return team.send(id, message);
    },
    stop(id) {
      verifyTool();
      return getScheduler().stop(id);
    },
    resume(id) {
      verifyTool();
      return getScheduler().resume(id);
    },
    closeAgent(id) {
      verifyTool();
      return getScheduler().closeAgent(id);
    },
    async mutateRole(request, approve) {
      const current = verifyTool();
      const scope = options.toolSignal();
      await verifyWorkspace();
      verifyTool();
      let input: TeamRoleInput;
      if ('roleSlug' in request) {
        const role = knownRoles.get(request.roleSlug);
        if (!role)
          throw new AppError('TEAM_ROLE_UNKNOWN', '请先列出当前项目角色并核对授权版本。', 409);
        input = { action: request.action, id: role.id, version: role.version };
      } else input = request;
      if (
        input.action !== 'list' &&
        (!canWrite() || teamWorkspaceIdentity(projectPath) !== boundWorkspace())
      )
        return teamDenied();
      const result = await roles.mutate(
        input,
        { projectId, mode: current.mode, signal: scope },
        async (operation) => {
          await verifyWorkspace();
          verifyTool();
          if (!canWrite()) return teamDenied();
          const approved = await approve(operation);
          await verifyWorkspace();
          verifyTool();
          if (!canWrite()) return teamDenied();
          return approved;
        },
      );
      const remember = ({ id, source, slug, version }: NonNullable<TeamSpawn['role']>) => {
        knownRoles.set(slug, { id, source, slug, version });
      };
      if ('roles' in result && result.roles) {
        knownRoles.clear();
        for (const item of result.roles) remember(item);
      }
      if (input.action === 'revoke' || input.action === 'update') {
        for (const [slug, item] of knownRoles) if (item.id === input.id) knownRoles.delete(slug);
      }
      if ('role' in result && result.role) remember(result.role);
      return result;
    },
  };

  function incomplete(): string | undefined {
    if (Array.from(latest).some(([id, receipt]) => collected.get(id) !== receipt))
      return '主会话结束时仍有具名子任务未收尾或未领取终态。';
    return undefined;
  }
  return {
    tools,
    async stopHook(event, _tool, options) {
      if (
        event.hook_event_name !== 'Stop' ||
        event.agent_id ||
        event.session_id !== sdkSessionId ||
        signal.aborted ||
        options.signal.aborted ||
        reminded ||
        !incomplete()
      )
        return {};
      reminded = true;
      return {
        decision: 'block',
        reason:
          '仍有具名子任务未领取最新回执。调用 wait_agent 等待并领取终态，按任务汇总完成、失败、停止和未启动项后作答。',
      };
    },
    stopFromWorkbench(id) {
      const task = scheduler?.list().find((item) => teamSubagentId(run.id, item) === id);
      if (!task || !scheduler) return false;
      scheduler.stop(task.id);
      return true;
    },
    incomplete,
    async close() {
      await scheduler?.close();
    },
  };
}
