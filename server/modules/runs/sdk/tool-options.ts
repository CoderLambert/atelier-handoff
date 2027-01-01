/**
 * @file 装配 SDK 工具、委派和权限策略。
 * @implementation 普通只读与原生运行支持点名；受控编辑可派发只读角色，提案只从独立调查快照装配角色。
 * @updated 2027-01-02T02:12:00+08:00
 */
import type { CanUseTool, Options } from '@anthropic-ai/claude-agent-sdk';
import type { Run, Session } from '#shared/types.js';
import { RENDER_UI_TOOL_NAME } from '#shared/ui-catalog/index.js';
import { nativeReadTools, nativeWorkTools } from '#server/infra/agent/native-harness.js';
import {
  draftTools,
  exitPlanTool,
  proposalPrompt,
  type PlanProposalSdk,
} from '../plan/proposal-sdk.js';

export function canResolveDelegation(
  run: Run,
  session: Pick<Session, 'origin' | 'agentRevisionId'>,
  projectId: string,
) {
  return (
    run.projectId === projectId &&
    (run.mode === 'readonly' || run.executor === 'project-v1' || run.executor === 'native-v1') &&
    session.origin !== 'schedule' &&
    !session.agentRevisionId &&
    !run.purpose &&
    !run.agent &&
    !run.advisor &&
    !run.sideChat &&
    !run.literalInitialPrompt &&
    !run.channelRouteRevision &&
    !run.scheduleMeta &&
    !run.retryOf
  );
}

interface SdkTools {
  native: boolean;
  read: boolean;
  glob?: boolean;
  search?: boolean;
  write?: boolean;
  command?: boolean;
  workspaceFree?: boolean;
  delegate: boolean;
  dynamicAgents?: Options['agents'];
  exploreTools: string[];
  workerTools: string[];
  skills: string[];
  plugins: Options['plugins'];
  mcpServers: Options['mcpServers'];
  deferredMcpTools?: boolean;
  planning: { enabledNativeTools: string[]; disabledNativeTools: string[] };
  canUseTool?: CanUseTool;
  proposalPermission?: CanUseTool;
  investigation?: PlanProposalSdk['investigation'];
}

export function buildRunSdkToolOptions({
  native,
  read,
  glob = read,
  search = read,
  write = false,
  command = false,
  workspaceFree = false,
  delegate,
  dynamicAgents,
  exploreTools,
  workerTools,
  skills,
  plugins,
  mcpServers,
  deferredMcpTools = false,
  planning,
  canUseTool,
  proposalPermission,
  investigation,
}: SdkTools): Options {
  const base: Options = {
    allowedTools: [],
    settingSources: [],
    ...(native ? {} : { settings: { disableSkillShellExecution: true } }),
    strictMcpConfig: true,
    mcpServers,
  };
  if (workspaceFree)
    return {
      ...base,
      tools: [],
      skills: [],
      plugins: [],
      disallowedTools: [
        'Read',
        'Glob',
        'Grep',
        'Bash',
        'TaskStop',
        'Write',
        'Edit',
        'NotebookEdit',
        'WebFetch',
        'WebSearch',
        'Agent',
        'Task',
        'Skill',
        ...planning.disabledNativeTools,
      ],
      permissionMode: 'default',
      canUseTool: async (toolName, input) =>
        toolName === 'mcp__atelier__list_cross_project_scheduled_tasks' ||
        toolName === RENDER_UI_TOOL_NAME
          ? { behavior: 'allow', updatedInput: input }
          : {
              behavior: 'deny',
              message: '无项目会话仅允许使用受控只读工具。',
            },
      persistSession: true,
    };
  if (proposalPermission) {
    const research = !native && investigation && Object.keys(investigation.agents).length > 0;
    return {
      ...base,
      tools: [
        ...(read ? ['Read'] : []),
        ...(glob ? ['Glob'] : []),
        ...(search ? ['Grep'] : []),
        ...(research ? ['Agent'] : []),
        ...draftTools,
        exitPlanTool,
      ],
      skills: [],
      plugins: [],
      permissionMode: 'plan',
      canUseTool: proposalPermission,
      persistSession: false,
      verbatimPrompts: true,
      ...(research ? { agents: investigation.agents } : {}),
      systemPrompt: investigation?.guidance
        ? { ...proposalPrompt, prompt: `${proposalPrompt.prompt}\n${investigation.guidance}` }
        : proposalPrompt,
    };
  }
  return {
    ...base,
    tools: [
      ...(native
        ? nativeWorkTools
        : [
            ...(read ? ['Read'] : []),
            ...(glob ? ['Glob'] : []),
            ...(search ? ['Grep'] : []),
            ...(write ? ['Write', 'Edit'] : []),
            ...(command ? ['Bash', 'TaskStop'] : []),
          ]),
      ...planning.enabledNativeTools,
      ...(native || skills.length ? ['Skill'] : []),
      ...(deferredMcpTools && Object.keys(mcpServers ?? {}).length ? ['ToolSearch'] : []),
      ...(delegate ? ['Agent'] : []),
    ],
    ...(delegate
      ? {
          agents: {
            ...dynamicAgents,
            'atelier-explore': {
              description:
                'Research an independent project question and report evidence. Read only.',
              prompt: native
                ? 'Investigate the specified question using available read tools. Return evidence and remaining uncertainty.'
                : 'Use the brief as your scope. Read only the authorized project. Return concise findings, references and limitations.',
              tools: exploreTools,
              model: 'inherit',
              omitClaudeMd: true,
            },
            'atelier-worker': {
              description:
                'Execute an independent project task, including authorized file edits and sandboxed commands.',
              prompt: native
                ? 'Use the brief as your scope. Verify effects and report concrete results. Coordinate shared file edits with the parent.'
                : 'Use the brief as your scope. Respect approvals, stop on denial, and report actual checks, modified files and blockers.',
              tools: workerTools,
              model: 'inherit',
              omitClaudeMd: true,
            },
          },
        }
      : {}),
    skills,
    disallowedTools: [
      ...(native
        ? []
        : [
            ...(write ? [] : ['Write', 'Edit']),
            ...(command ? [] : ['Bash', 'TaskStop']),
            'NotebookEdit',
            'WebFetch',
          ]),
      ...(delegate ? [] : ['Agent', 'Task']),
      ...planning.disabledNativeTools,
      'WebSearch',
    ],
    plugins,
    permissionMode: 'default',
    canUseTool:
      canUseTool ??
      (async (_toolName, input) =>
        native
          ? { behavior: 'allow', updatedInput: input }
          : { behavior: 'deny', message: '请使用工作台提供的受控工具。' }),
    persistSession: true,
  };
}

export function buildSubagentToolLists({
  native,
  canRead,
  canSearch,
  canWrite = false,
  canCommand = false,
  taskGraph = false,
  hasAttachments,
  mcpInputs,
}: {
  native: boolean;
  canRead: boolean;
  canSearch: boolean;
  canWrite?: boolean;
  canCommand?: boolean;
  taskGraph?: boolean;
  hasAttachments: boolean;
  mcpInputs: ReadonlyMap<string, unknown>;
}) {
  const local = (names: string[]) =>
    names.map((name) => `mcp__atelier__${name}`).filter((name) => mcpInputs.has(name));
  const exploreTools = [
    ...(native
      ? nativeReadTools.filter((name) => name !== 'Read')
      : [...(canRead ? ['Glob'] : []), ...(canSearch ? ['Grep'] : [])]),
    ...(canRead || hasAttachments ? ['Read'] : []),
    ...(taskGraph ? ['TaskList', 'TaskGet'] : []),
    ...local(['web_search', 'web_fetch', 'read_tool_output']),
  ];
  const workerTools = [
    ...exploreTools,
    ...(taskGraph ? ['TaskUpdate'] : []),
    ...(native
      ? nativeWorkTools.filter((name) => !exploreTools.includes(name))
      : [...(canWrite ? ['Write', 'Edit'] : []), ...(canCommand ? ['Bash', 'TaskStop'] : [])]),
    ...local(['delete_file']),
  ];
  return { exploreTools, workerTools };
}
