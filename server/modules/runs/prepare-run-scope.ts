/**
 * @file 解析运行的智能体、Skill、MCP 和浏览器授权范围。
 * @implementation 解析扩展与浏览器授权并生成可复核的授权指纹，独立助手不继承扩展或浏览器授权。
 * @updated 2026-11-30T14:25:00+08:00
 */
import type { WorkspaceFreeToolPolicy } from '#shared/run/tool-policy.js';
import { isWorkspaceFreeScope, runScopeKey, type RunScope } from '#shared/run/scope.js';
import { AppError, type Session } from '#shared/types.js';
import type { AgentProfiles } from '#server/infra/agent/profiles.js';
import { agentCapabilitiesFor, resolveAgentExtensions } from '#server/infra/agent/scope.js';
import type { DesktopBrowserAccess } from '#server/infra/desktop/browser-access.js';
import { extensionSlash, type ProjectExtensions } from '#server/infra/skills/extensions.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import type { RunSkill } from '#server/infra/skills/run-skills.js';
import {
  applySkillScope,
  resolveSkillSelections,
  type SkillInheritance,
} from '#server/infra/skills/inheritance.js';
import type { WorktreeRecord } from '#server/modules/git/index.js';
import type { AdvisorService, ResolvedRunAdvisor } from '#server/modules/advisors/index.js';
import type { SkillScope } from '#server/modules/skills/index.js';
import type { Executor, SessionMessageInput } from './message-input.js';

export function prepareRunScope({
  agents,
  extensions,
  inheritance,
  skills,
  advisors,
  browserAccess,
  runScope,
  workspaceFreeToolPolicy,
  session,
  request,
  discussion = false,
  executor,
  retryOf,
  workspacePath,
  binding,
  allowedSkillIds,
}: {
  agents: Pick<AgentProfiles, 'requireReady'>;
  extensions: Pick<ProjectExtensions, 'get' | 'resolve'>;
  inheritance: Pick<SkillInheritance, 'snapshot'>;
  skills: SkillScope;
  advisors?: Pick<AdvisorService, 'resolveForRun'>;
  browserAccess: Pick<DesktopBrowserAccess, 'read'>;
  runScope: RunScope;
  workspaceFreeToolPolicy?: WorkspaceFreeToolPolicy;
  session: Session;
  request: SessionMessageInput;
  discussion?: boolean;
  executor: Executor;
  retryOf: string | null;
  workspacePath: string | null;
  binding: Pick<WorktreeRecord, 'id' | 'branch'> | undefined;
  allowedSkillIds?: ReadonlySet<string>;
}) {
  const scopeKey = runScopeKey(runScope);
  const resolveAdvisor = (): ResolvedRunAdvisor | undefined => {
    if (!request.advisorId || !advisors) return undefined;
    return advisors.resolveForRun({
      advisorId: request.advisorId,
      workspaceFree: isWorkspaceFreeScope(runScope),
      projectPath: workspacePath,
      agentRevisionId: session.agentRevisionId,
      requestedMode: request.mode,
    });
  };
  if (isWorkspaceFreeScope(runScope)) {
    if (request.slashSelectionId || request.extensionSelections.length)
      throw new AppError('EXTENSION_SLASH_MISMATCH', '无项目运行不支持扩展或斜杠技能。', 403);
    const resolvedAdvisor = resolveAdvisor();
    const resolveWorkspaceFreeScope = (currentAdvisor: ResolvedRunAdvisor | undefined) => {
      const scope = fingerprint(
        JSON.stringify({
          runScope: scopeKey,
          ...(workspaceFreeToolPolicy === 'text_only' ? { workspaceFreeToolPolicy } : {}),
          ...(currentAdvisor
            ? {
                advisor: [
                  currentAdvisor.advisor.id,
                  currentAdvisor.advisor.hash,
                  ...(currentAdvisor.memberAdvisors?.map((m) => `${m.id}:${m.hash}`) ?? []),
                ],
              }
            : {}),
        }),
      );
      return { skills: [] as RunSkill[], browserRevision: undefined, scope };
    };
    const advisorPrefix = resolvedAdvisor ? `${resolvedAdvisor.promptOverlay}\n\n` : '';
    return {
      revision: undefined,
      capabilities: undefined,
      bundle: null,
      effectiveMode: resolvedAdvisor?.effectiveMode ?? request.mode,
      resolvedAdvisor,
      resolvedInput: advisorPrefix + request.text,
      initialScope: () => resolveWorkspaceFreeScope(resolvedAdvisor),
      recheckScope: () => resolveWorkspaceFreeScope(resolveAdvisor()),
    };
  }
  const projectId = runScope.projectId;
  const revision = session.agentRevisionId
    ? agents.requireReady(projectId, session.agentRevisionId)
    : undefined;
  const capabilities = revision
    ? agentCapabilitiesFor(revision, request.mode, Boolean(retryOf))
    : undefined;
  if (revision && request.mode === 'edit' && revision.config.mode !== 'edit')
    throw new AppError('AGENT_MODE_DENIED', '此智能体只允许只读运行。', 403);
  if (
    capabilities &&
    ((request.contextPaths.length && !capabilities.includes('context')) ||
      (request.attachmentIds.length && !capabilities.includes('attachments')))
  )
    throw new AppError('AGENT_CAPABILITY_DENIED', '此智能体未启用所选上下文或附件能力。', 403);
  const resolvedAdvisor = resolveAdvisor();
  const effectiveMode = resolvedAdvisor?.effectiveMode ?? request.mode;
  const skillInputs = () => skills.context(projectId, session, executor === 'native-v1');
  const resolveExtensions = (mode: SessionMessageInput['mode'] = effectiveMode) => {
    if (discussion || request.purpose || retryOf) {
      if (request.slashSelectionId)
        throw new AppError('EXTENSION_SLASH_MISMATCH', '此运行不支持斜杠扩展。');
      return null;
    }
    const { slashSelectionId } = request;
    if (slashSelectionId && !request.extensionSelections.some(({ id }) => id === slashSelectionId))
      throw new AppError('EXTENSION_SLASH_MISMATCH', '缺少所选斜杠扩展，请重新选择。');
    const context = skillInputs();
    const snapshot = inheritance.snapshot(context, true);
    const selections = resolveSkillSelections(snapshot, request.extensionSelections);
    const slash = extensionSlash(request.text);
    const hostSlashIds = selections.local
      .filter(({ name }) => name === slash?.name)
      .map(({ id }) => id);
    const bundle = revision
      ? resolveAgentExtensions(
          extensions,
          revision,
          mode,
          request.text,
          selections.project,
          slashSelectionId,
        )
      : extensions.resolve(projectId, mode, request.text, selections.project, undefined, {
          globalSkills: context.installed,
          hostSlashIds,
          slashSelectionId,
        });
    const scoped = applySkillScope(
      snapshot,
      bundle,
      context.installed,
      selections.local,
      request.text,
      allowedSkillIds,
      slashSelectionId,
    );
    return { ...bundle, ...scoped, skillScope: skills.automatic(context, snapshot) };
  };
  const bundle = resolveExtensions(effectiveMode);
  const profilePrompt = revision
    ? `智能体 ${revision.config.name} 的任务说明（受本轮工具与权限约束）：\n${revision.config.instructions}\n\n`
    : '';
  const advisorPrefix = resolvedAdvisor ? `${resolvedAdvisor.promptOverlay}\n\n` : '';
  const resolvedInput = profilePrompt + advisorPrefix + (bundle?.prompt ?? request.text);
  const resolveScope = (
    currentBundle: ReturnType<typeof resolveExtensions>,
    currentAdvisor: ResolvedRunAdvisor | undefined,
  ) => {
    const skills: RunSkill[] = currentBundle?.skills ?? [];
    const policy =
      !discussion && !retryOf && (!capabilities || capabilities.includes('browser'))
        ? browserAccess.read(projectId)
        : undefined;
    const browserRevision =
      policy?.available && policy.enabled ? (policy.revision ?? undefined) : undefined;
    const scope = fingerprint(
      JSON.stringify({
        runScope: scopeKey,
        agent: revision?.id,
        used: currentBundle?.used,
        mcp: currentBundle?.mcp,
        skills,
        browserRevision,
        ...(executor === 'native-v1' ? { executor } : {}),
        ...(currentAdvisor
          ? {
              advisor: [
                currentAdvisor.advisor.id,
                currentAdvisor.advisor.hash,
                ...(currentAdvisor.memberAdvisors?.map((m) => `${m.id}:${m.hash}`) ?? []),
              ],
            }
          : {}),
        ...(binding ? { worktree: [binding.id, binding.branch, workspacePath] } : {}),
      }),
    );
    return { skills, browserRevision, scope };
  };
  return {
    revision,
    capabilities,
    bundle,
    effectiveMode,
    resolvedAdvisor,
    resolvedInput,
    initialScope: () => resolveScope(bundle, resolvedAdvisor),
    recheckScope: () => {
      const nextAdvisor = resolveAdvisor();
      return resolveScope(
        resolveExtensions(nextAdvisor?.effectiveMode ?? request.mode),
        nextAdvisor,
      );
    },
  };
}
