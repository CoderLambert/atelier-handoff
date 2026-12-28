/**
 * @file 编译专家顾问定义本轮消息层注入的 <advisor_overlay> 片段。
 * @implementation 仅生成本轮用户消息前置块，保持顶层 System Prompt 与 tools 逐字节不变以保护 Prefix Cache；组合审查附带并行只读子代理编排指引。
 * @updated 2026-12-13T23:45:00-08:00
 */
import { isCompositeAdvisor, type AdvisorDefinition } from './schema.js';

function renderMemberTrack(member: AdvisorDefinition): string {
  const lines: string[] = [
    `<review_track id="${member.id}" name="${member.name}">`,
    `职责：${member.sections.mission}`,
    '核心红线：',
    ...member.sections.criticalRules.map((rule) => `- ${rule}`),
  ];
  if (member.sections.checklist.length > 0) {
    lines.push('检查清单：', ...member.sections.checklist.map((item) => `- ${item}`));
  }
  lines.push('</review_track>');
  return lines.join('\n');
}

export function compileAdvisorOverlay(
  advisor: AdvisorDefinition,
  memberAdvisors: readonly AdvisorDefinition[] = [],
): string {
  const modeHint =
    advisor.mode === 'advisory'
      ? '只读咨询模式：禁止修改文件或执行写入命令，如发现需要修改之处，仅给出清晰建议与定位。'
      : '受控执行模式：在当前会话既有权限边界内执行任务，严格遵守下方核心红线。';
  const composite = isCompositeAdvisor(advisor);
  const compositeAttr = composite ? ' composite="true"' : '';

  const lines: string[] = [
    `<advisor_overlay id="${advisor.id}" mode="${advisor.mode}" hash="${advisor.hash}"${compositeAttr}>`,
    `当前轮次激活专家：${advisor.name}（${modeHint}）`,
    '',
    '## Mission',
    advisor.sections.mission,
    '',
    '## Critical Rules',
    ...advisor.sections.criticalRules.map((rule) => `- ${rule}`),
  ];

  if (advisor.sections.checklist.length > 0) {
    lines.push('', '## Checklist', ...advisor.sections.checklist.map((item) => `- ${item}`));
  }

  if (composite && advisor.members?.length) {
    const byId = new Map(memberAdvisors.map((member) => [member.id, member]));
    const trackNames = advisor.members.map((id) => byId.get(id)?.name ?? id);
    lines.push(
      '',
      '## Parallel Review Tracks',
      `并行审查维度：${trackNames.join(' + ')}`,
      '- 若当前会话已开放 `Agent` 工具，请在同一批内并行派发只读探索子代理（`subagent_type: "atelier-explore"`，每个维度 1 个子任务，严禁派发 `atelier-worker` 或执行任何文件修改/写入命令）；子任务无法看到聊天历史，请在 brief 中完整传入目标范围与对应 `<review_track>` 的红线及检查项。',
      '- 若当前为无项目独立助手（未开放 `Agent` 工具）或某路并行子任务被中途取消，则仅基于已获得的只读证据完成其余维度核查，并在汇总报告中明确标注已取消或未完成的维度。',
      '- 收齐结果后统一去重合并，按「🔴 Blocker（必须修复）」「🟡 Suggestion（建议改进）」「💭 Nit（可选微调）」三级输出最终报告，每条发现标注所属审查维度与具体文件/边界定位。',
    );
    for (const memberId of advisor.members) {
      const member = byId.get(memberId);
      if (member) {
        lines.push('', renderMemberTrack(member));
      } else {
        lines.push('', `- ${memberId}（未在当前目录找到独立定义，按组合红线覆盖该维度）`);
      }
    }
  }

  if (advisor.sections.extraBody) {
    lines.push('', advisor.sections.extraBody);
  }

  lines.push('</advisor_overlay>');
  return lines.join('\n');
}

/**
 * Formats an advisor definition into a clean, self-contained Markdown prompt suitable for
 * one-click clipboard copy and reuse in external LLM tools or system prompts.
 */
export function formatAdvisorCopyPrompt(
  advisor: AdvisorDefinition,
  memberAdvisors: readonly AdvisorDefinition[] = [],
): string {
  const modeLabel = advisor.mode === 'advisory' ? '只读咨询模式（不修改文件）' : '受控执行模式';
  const lines: string[] = [
    `# ${advisor.name}`,
    '',
    `> 模式：${modeLabel} · ${advisor.summary}`,
    '',
    '## Mission',
    advisor.sections.mission,
    '',
    '## Critical Rules',
    ...advisor.sections.criticalRules.map((rule) => `- ${rule}`),
  ];

  if (advisor.sections.checklist.length > 0) {
    lines.push('', '## Checklist', ...advisor.sections.checklist.map((item) => `- ${item}`));
  }

  if (isCompositeAdvisor(advisor) && advisor.members?.length) {
    const byId = new Map(memberAdvisors.map((member) => [member.id, member]));
    lines.push('', '## Parallel Review Tracks');
    for (const memberId of advisor.members) {
      const member = byId.get(memberId);
      if (member) {
        lines.push(
          '',
          `### ${member.name}`,
          member.sections.mission,
          '',
          ...member.sections.criticalRules.map((rule) => `- ${rule}`),
        );
        if (member.sections.checklist.length > 0) {
          lines.push('', ...member.sections.checklist.map((item) => `- ${item}`));
        }
      } else {
        lines.push('', `- ${memberId}`);
      }
    }
  }

  if (advisor.sections.extraBody) {
    lines.push('', advisor.sections.extraBody);
  }

  return lines.join('\n');
}
