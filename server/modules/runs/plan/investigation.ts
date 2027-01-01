/**
 * @file 授予单次提案中显式点名的前台只读调查资格。
 * @implementation 装配前校验接收时固定的角色身份，指引独立调查同批派发，读取复核会话与绑定，父级提交前永久封口。
 * @updated 2027-01-02T01:21:07+08:00
 */
import type { AgentDefinition, PreToolUseHookInput } from '@anthropic-ai/claude-agent-sdk';
import { resolveRunScope } from '#shared/run/scope.js';
import { agentMentions } from '#shared/subagents/mentions.js';
import type { AgentCard } from '#shared/agents.js';
import { AppError, type Run } from '#shared/types.js';
import type { SubagentRun } from '#server/infra/agent/subagent-run.js';
import { assertSubagentBindings, resolveRunSubagents } from '#server/modules/subagents/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import type { Store } from '#server/store.js';
import { supportsSessionPlan } from './session-mode.js';

const enabled = () =>
  process.env.ATELIER_ENABLE_PLAN_SUBAGENTS === '1' &&
  process.env.ATELIER_DISABLE_SUBAGENTS !== '1';
const readTools = ['Read', 'Glob', 'Grep'];
const explore = 'atelier-explore';

function eligible(store: Store, run: Run, workspace: string) {
  const scope = resolveRunScope(run);
  if (
    !enabled() ||
    !run.projectId ||
    scope.kind !== 'workspace' ||
    scope.projectId !== run.projectId ||
    scope.worktreeId ||
    run.workspacePath !== workspace ||
    run.purpose !== 'plan-proposal' ||
    run.executor !== 'project-v1' ||
    run.mode !== 'readonly' ||
    run.proposal ||
    run.agent ||
    run.advisor ||
    run.retryOf ||
    run.sideChat ||
    run.channelRouteRevision ||
    run.scheduleMeta ||
    run.literalInitialPrompt ||
    run.attachmentIds.length ||
    run.contextPaths.length ||
    run.extensions?.length
  )
    return false;
  const session = store.get('sessions', run.sessionId);
  const project = store.get('projects', run.projectId);
  return (
    project.available &&
    project.path === workspace &&
    session.status === 'active' &&
    session.projectId === run.projectId &&
    store.repos.projectSessionRefs.has(project.id, session.id) &&
    !session.agentRevisionId &&
    !store.gitWorktrees.forSession(session.id) &&
    supportsSessionPlan(store, session) &&
    (!run.livePlan ||
      (session.planMode?.mode === 'on' &&
        run.livePlan.phase === 'planning' &&
        !run.livePlan.revisions.length))
  );
}

export interface InvestigationInput {
  subagents: SubagentRun;
  exploreTools: readonly string[];
  listProfiles?: (projectId: string) => readonly AgentCard[];
}

export async function bindProposalInvestigation(
  store: Store,
  run: Run,
  workspace: string,
  { subagents, exploreTools, listProfiles }: InvestigationInput,
) {
  const projectId = run.projectId;
  if (!projectId || !eligible(store, run, workspace) || !agentMentions(run.prompt).length) return;
  const expectedBindings = run.subagentBindings;
  if (expectedBindings === undefined)
    throw new AppError('SUBAGENT_BINDING_CHANGED', '规划调查缺少点名身份快照，请重新发送。', 409);
  const readGuidance =
    'Only use project read tools. Use Glob to locate files; Grep requires a single project file path. Return evidence only.';
  const tools = readTools.filter((name) => exploreTools.includes(name));
  const resolved = await resolveRunSubagents({
    projectId,
    projectRoot: workspace,
    workingDirectory: workspace,
    mode: 'readonly',
    prompt: run.prompt,
    expectedBindings,
    parentTools: tools,
    listProfiles,
  });
  const agents: Record<string, AgentDefinition> = {};
  const unavailable = new Set(resolved.unavailable);
  for (const name of resolved.requested) {
    if (unavailable.has(name)) continue;
    const role = resolved.agents[name];
    if (name === explore && tools.length) {
      agents[name] = {
        description: 'Read-only proposal research',
        prompt: readGuidance,
        tools,
        model: 'inherit',
        omitClaudeMd: true,
      };
      continue;
    }
    const allowed = tools.filter((tool) => role?.tools?.includes(tool));
    if (!role || !allowed.length || !resolved.identities.has(name) || name === 'atelier-worker') {
      unavailable.add(name);
      continue;
    }
    agents[name] = {
      description: role.description,
      prompt: `${role.prompt}\n${readGuidance}`,
      tools: allowed,
      omitClaudeMd: true,
      ...(role.model && { model: role.model }),
      ...(role.maxTurns && { maxTurns: role.maxTurns }),
    };
  }
  const targets = subagents.bindDelegation({ ...resolved, agents, unavailable: [...unavailable] });
  const names = new Set(targets.requested);
  let sealed = false;
  return {
    agents: Object.fromEntries(Object.entries(agents).filter(([name]) => names.has(name))),
    guidance: [
      targets.requested.length &&
        `仅在提交方案前调用前台 Agent 调查，subagent_type 精确匹配：${targets.requested.join('、')}。独立目标应在同一条助手回复中发出多条 Agent 工具调用，有依赖的目标等待前置报告后再派发。每条调用只传当前目标和范围，不传历史或其他子任务的提示。仅依据各自实际返回的报告引用证据。`,
      targets.unavailable.length && `不可用，须说明未派发：${targets.unavailable.join('、')}。`,
    ]
      .filter(Boolean)
      .join('\n'),
    check(event: PreToolUseHookInput, input: Record<string, unknown>) {
      const current = store.get('runs', run.id);
      assertSubagentBindings(expectedBindings, current.subagentBindings);
      if (
        sealed ||
        event.permission_mode !== 'plan' ||
        current.status !== 'running' ||
        current.sessionId !== run.sessionId ||
        current.projectId !== projectId ||
        current.prompt !== run.prompt ||
        Boolean(current.livePlan) !== Boolean(run.livePlan) ||
        !eligible(store, current, workspace)
      )
        throw new Error('本轮规划调查权限已失效。');
      if (event.agent_id !== undefined) {
        if (!event.agent_id || !tools.includes(event.tool_name))
          throw new Error('规划子任务仅允许项目只读工具。');
      } else if (
        event.agent_type !== undefined ||
        event.tool_name !== 'Agent' ||
        typeof input.subagent_type !== 'string' ||
        !names.has(input.subagent_type) ||
        input.run_in_background
      )
        throw new Error('只允许本轮点名的前台调查。');
    },
    async verifyGrep(path: unknown) {
      // Native recursive search can include hard links or sensitive files beneath an allowed directory.
      if (typeof path !== 'string') throw new Error('规划调查只允许在指定项目文件内搜索。');
      await resolveProjectPath(workspace, path);
    },
    seal() {
      const failure = subagents.delegationFailure();
      if (subagents.active || failure) throw new Error(failure ?? '请等待规划调查结束。');
      sealed = true;
      subagents.endDelegationTurn();
    },
  };
}
