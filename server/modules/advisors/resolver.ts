/**
 * @file 解析单轮运行请求的专家顾问并强制执行安全边界。
 * @implementation 拦截绑定智能体冲突、无项目执行专家越权，并将 advisory 模式收敛为 readonly 同时编译消息层覆盖块。
 * @updated 2026-12-11T04:42:00-08:00
 */
import { compileAdvisorOverlay, type AdvisorDefinition } from '#shared/advisors/index.js';
import { AppError, type Mode } from '#shared/types.js';
import { loadAdvisorCatalog, type AdvisorDirectoryOptions } from './registry.js';

export interface ResolvedRunAdvisor {
  advisor: AdvisorDefinition;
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
  const advisor = fullCatalog.items.find((item) => item.id === params.advisorId);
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

  const effectiveMode: Mode = advisor.mode === 'advisory' ? 'readonly' : params.requestedMode;
  return {
    advisor,
    effectiveMode,
    promptOverlay: compileAdvisorOverlay(advisor),
  };
}
