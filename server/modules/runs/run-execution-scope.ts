/**
 * @file 按显式 RunScope 解析运行的目录、Skill 绑定与工作区隔离上下文。
 * @implementation 为 workspace_free 运行提供独立的私有空目录并清空项目 Skill/扩展/子任务能力，避免 server/agent.ts 膨胀越线。
 * @updated 2026-12-27T19:00:00-08:00
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import type { WorkspaceFreeToolPolicy } from '#shared/run/tool-policy.js';
import { AppError } from '#shared/errors.js';
import { renderUiSystemGuidance } from '#shared/ui-catalog/index.js';
import { isWorkspaceFreeScope, resolveRunScope, type RunScope } from '#shared/run/scope.js';
import type { Project, Run } from '#shared/types.js';
import type { RunSkill } from '#server/infra/skills/run-skills.js';
import { sdkSkillName } from '#server/infra/skills/run-skills.js';
import {
  hasSkillToolBindingConfig,
  readSkillToolBindings,
} from '#server/infra/skills/tool-bindings.js';
import type { Store } from '#server/store.js';
import { isCurrentProjectSkill } from '#server/infra/skills/extensions.js';
import { controlledPresetSystemPrompt } from '#server/infra/agent/native-harness.js';
import { buildAssistantSystemPrompt, formatLocalDate } from './run-environment.js';

export interface RunExecutionContext {
  runScope: RunScope;
  workspaceFree: boolean;
  project: Project | undefined;
  projectId: string | null;
  assistant: boolean;
  workingDirectory: string;
  automaticSkills: RunSkill[];
  skillBindings: {
    skill: Pick<NonNullable<Run['extensions']>[number], 'id' | 'name' | 'version'>;
    binding: ReturnType<typeof readSkillToolBindings>[number];
  }[];
  weatherEnabled: boolean;
  hasSelectedSkill: boolean;
  candidates: Map<string, RunSkill>;
  packages: Map<string, RunSkill>;
}

export function systemPromptForRun(opts: {
  workspaceFree: boolean;
  workspaceFreeToolPolicy?: WorkspaceFreeToolPolicy;
  approvalMode?: Run['approvalMode'];
  delegate: boolean;
  planGuidance: string;
  assistant: boolean;
}): NonNullable<Options['systemPrompt']> {
  if (opts.workspaceFree) return workspaceFreeSystemPrompt(opts.workspaceFreeToolPolicy);
  if (opts.assistant) return buildAssistantSystemPrompt();
  const approvalInstruction =
    (opts.approvalMode === 'automatic'
      ? '本轮已启用全工具自动化，应用会自动裁决本轮已授权工具的审批；跨项目 MCP 调用仍需逐次人工审批。按工具返回结果继续任务。'
      : opts.approvalMode === 'auto_edits'
        ? '本轮已启用自动改代码模式：文件写入与编辑自动放行，但 Bash 命令、删除文件及外部高危操作仍需逐次人工审批。'
        : '本轮按工具操作需要逐次审批。') +
    '运行中途用户可能切换审批档位，后续工具调用始终以应用最新的实时审批裁决为准。';
  return controlledPresetSystemPrompt({
    today: formatLocalDate(),
    approvalInstruction,
    delegate: opts.delegate,
    planGuidance: opts.planGuidance,
  });
}

export function workspaceFreeSystemPrompt(
  policy: WorkspaceFreeToolPolicy = 'cross_project_readonly',
): NonNullable<Options['systemPrompt']> {
  return {
    type: 'custom',
    snapshot: false,
    prompt:
      `当前本地日期：${formatLocalDate()}。你是 Atelier 的无项目独立助手（workspace_free 模式）。使用用户的语言，先给结论，简洁说明实际结果。当前会话未挂载任何项目工作区，不具备项目文件读写、终端、浏览器、扩展、Skill 或本机执行权限。` +
      (policy === 'text_only'
        ? '本轮只处理文本，不提供工具或跨项目数据。'
        : `如需了解跨项目定时任务状态，可调用只读工具 list_cross_project_scheduled_tasks。${renderUiSystemGuidance()}`) +
      '不得宣称执行了任何暂停、触发或文件修改操作。',
  };
}

export function resolveRunExecutionContext({
  store,
  run,
  skills,
  native,
}: {
  store: Store;
  run: Run;
  skills: RunSkill[];
  native: boolean;
}): RunExecutionContext {
  const runScope = resolveRunScope(run);
  const workspaceFree = isWorkspaceFreeScope(runScope);
  if (workspaceFree) {
    const workingDirectory = join(store.directory, 'workspace-free');
    mkdirSync(workingDirectory, { recursive: true, mode: 0o700 });
    return {
      runScope,
      workspaceFree: true,
      project: undefined,
      projectId: null,
      assistant: false,
      workingDirectory,
      automaticSkills: [],
      skillBindings: [],
      weatherEnabled: false,
      hasSelectedSkill: false,
      candidates: new Map(),
      packages: new Map(),
    };
  }
  if (runScope.projectId === channelAssistantProjectId)
    throw new AppError('RUN_SCOPE_MISMATCH', '旧通道工作区不再接受运行。', 409);
  const project = store.get('projects', runScope.projectId);
  const assistant = false;
  const workingDirectory = run.workspacePath ?? project.path;
  const automaticSkills = skills.filter(
    (skill) =>
      !skill.manual &&
      !skill.global &&
      (!skill.local ||
        skill.local.source === 'workspace' ||
        skill.local.source === 'builtin' ||
        native),
  );
  const manualLocalSkills = skills.filter(
    (skill) =>
      skill.manual === true &&
      skill.local !== undefined &&
      (skill.local.source === 'workspace' || skill.local.source === 'builtin' || native),
  );
  const selectedSkills = (run.extensions ?? []).filter(({ kind }) => kind === 'skill');
  const installedSelections = selectedSkills.filter((skill) =>
    isCurrentProjectSkill(store, project.id, skill),
  );
  const skillBindings = installedSelections.flatMap((skill) =>
    readSkillToolBindings(store, project.id, skill.id).map((binding) => ({
      skill,
      binding,
    })),
  );
  const weatherEnabled = [
    ...automaticSkills.filter(({ local }) => !local),
    ...installedSelections,
  ].some(
    (skill) => skill.name === 'weather' && !hasSkillToolBindingConfig(store, project.id, skill.id),
  );
  return {
    runScope,
    workspaceFree: false,
    project,
    projectId: project.id,
    assistant,
    workingDirectory,
    automaticSkills,
    skillBindings,
    weatherEnabled,
    hasSelectedSkill: selectedSkills.length > 0,
    candidates: new Map(
      [...automaticSkills, ...manualLocalSkills].map((skill) => [sdkSkillName(skill), skill]),
    ),
    packages: new Map(
      skills.filter((skill) => !skill.local && skill.package).map((skill) => [skill.name, skill]),
    ),
  };
}
