/**
 * @file 编译专家顾问定义本轮消息层注入的 <advisor_overlay> 片段。
 * @implementation 仅生成本轮用户消息前置块，保持顶层 System Prompt 与 tools 逐字节不变以保护 Prefix Cache。
 * @updated 2026-12-11T04:42:00-08:00
 */
import type { AdvisorDefinition } from './schema.js';

export function compileAdvisorOverlay(advisor: AdvisorDefinition): string {
  const modeHint =
    advisor.mode === 'advisory'
      ? '只读咨询模式：禁止修改文件或执行写入命令，如发现需要修改之处，仅给出清晰建议与定位。'
      : '受控执行模式：在当前会话既有权限边界内执行任务，严格遵守下方核心红线。';

  const lines: string[] = [
    `<advisor_overlay id="${advisor.id}" mode="${advisor.mode}" hash="${advisor.hash}">`,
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

  if (advisor.sections.extraBody) {
    lines.push('', advisor.sections.extraBody);
  }

  lines.push('</advisor_overlay>');
  return lines.join('\n');
}
