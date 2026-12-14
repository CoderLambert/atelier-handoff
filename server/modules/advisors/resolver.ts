/**
 * @file 解析单轮运行请求的专家顾问并强制执行安全边界。
 * @implementation 拦截绑定智能体冲突、无项目执行专家越权与组合审查成员执行越权，并将 advisory 模式收敛为 readonly 同时编译消息层覆盖块。
 * @updated 2026-12-13T23:46:00-08:00
 */
import {
  compileAdvisorOverlay,
  isCompositeAdvisor,
  type AdvisorDefinition,
  type RunAdvisorMemberSnapshot,
} from '#shared/advisors/index.js';
import { AppError, type Mode } from '#shared/types.js';
import { loadAdvisorCatalog, type AdvisorDirectoryOptions } from './registry.js';

export interface ResolvedRunAdvisor {
  advisor: AdvisorDefinition;
  memberAdvisors?: AdvisorDefinition[];
  memberSnapshots?: RunAdvisorMemberSnapshot[];
  effectiveMode: Mode;
  promptOverlay: string;
}

export function resolveRunAdvisor(
  params: {
    advisorId: string;
    workspaceFree: boolean;
    projectPath: string | null;
    agentRevisionId?: string;
    requestedMode: Mode;
  },
  options: AdvisorDirectoryOptions = {},
): ResolvedRunAdvisor {
  if (params.agentRevisionId) {
    throw new AppError(
      'ADVISOR_AGENT_CONFLICT',
      '绑定智能体的会话不支持叠加专家顾问，请先移除专家顾问。',
      403,
    );
  }

  const fullCatalog = loadAdvisorCatalog(
    {
      workspaceFree: false,
      projectPath: params.workspaceFree ? null : params.projectPath,
    },
    options,
  );
  const byId = new Map(fullCatalog.items.map((item) => [item.id, item]));
  const advisor = byId.get(params.advisorId);
  if (!advisor) {
    throw new AppError('ADVISOR_NOT_FOUND', `未找到专家顾问「${params.advisorId}」。`, 404);
  }

  if (params.workspaceFree && (advisor.source === 'project' || advisor.mode !== 'advisory')) {
    throw new AppError(
      'ADVISOR_WORKSPACE_FREE_DENIED',
      '无项目独立助手仅支持只读咨询专家，不支持项目级或执行型专家。',
      403,
    );
  }

  let memberAdvisors: AdvisorDefinition[] | undefined;
  let memberSnapshots: RunAdvisorMemberSnapshot[] | undefined;
  if (isCompositeAdvisor(advisor) && advisor.members?.length) {
    if (advisor.mode !== 'advisory') {
      throw new AppError(
        'ADVISOR_COMPOSITE_READONLY_VIOLATION',
        '组合审查仅支持只读咨询模式。',
        403,
      );
    }
    memberAdvisors = [];
    memberSnapshots = [];
    for (const memberId of advisor.members) {
      const member = byId.get(memberId);
      if (member) {
        if (member.mode !== 'advisory') {
          throw new AppError(
            'ADVISOR_COMPOSITE_READONLY_VIOLATION',
            `组合审查成员「${member.name}」必须为只读咨询模式，禁止包含执行型专家。`,
            403,
          );
        }
        if (params.workspaceFree && member.source === 'project') {
          throw new AppError(
            'ADVISOR_WORKSPACE_FREE_DENIED',
            '无项目独立助手不支持包含项目级成员的组合审查。',
            403,
          );
        }
        memberAdvisors.push(member);
      }
      memberSnapshots.push({ id: memberId, name: member?.name ?? memberId });
    }
  }

  const effectiveMode: Mode = advisor.mode === 'advisory' ? 'readonly' : params.requestedMode;
  return {
    advisor,
    ...(memberAdvisors?.length ? { memberAdvisors } : {}),
    ...(memberSnapshots?.length ? { memberSnapshots } : {}),
    effectiveMode,
    promptOverlay: compileAdvisorOverlay(advisor, memberAdvisors),
  };
}
