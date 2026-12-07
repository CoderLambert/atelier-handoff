/**
 * @file 构造工单各阶段原子会话的结构化初始提示词。
 * @implementation 按 Plan / Implement / Review / Fix 阶段注入工单描述、方案摘要或打回修改意见，避免跨阶段上下文膨胀。
 * @updated 2026-12-07T06:58:00-06:00
 */
import type { Ticket, TicketStage } from '#shared/tickets/types.js';

export function buildStagePrompt(
  ticket: Ticket,
  stage: TicketStage,
  options?: { planSummary?: string | null },
): string {
  const header = `工单 ${ticket.code}：${ticket.title}\n分支：${ticket.branch}（基线：${ticket.baseBranch}）`;
  const desc = ticket.description.trim() ? `\n\n需求描述：\n${ticket.description.trim()}` : '';

  if (stage.kind === 'plan') {
    return `${header}${desc}\n\n当前为【Plan 只读规划阶段】：请阅读相关代码，给出简洁、可执行的实现方案与影响文件清单；本阶段不要修改代码。`;
  }
  if (stage.kind === 'implement') {
    const planBlock = options?.planSummary?.trim()
      ? `\n\n已确认的方案摘要：\n${options.planSummary.trim()}`
      : '';
    return `${header}${desc}${planBlock}\n\n当前为【Implement 编码实现阶段】：请在当前工单分支/工作区完成代码修改并运行必要的本地类型检查与单元测试。`;
  }
  if (stage.kind === 'review') {
    return `${header}${desc}\n\n当前为【Review 只读自检阶段】：请审查当前工作区的 git diff，核对需求覆盖度、边界条件与测试结果，给出简明验收结论。`;
  }
  const fb = stage.feedback?.trim() ? `\n\n验收打回修改意见：\n${stage.feedback.trim()}` : '';
  return `${header}${desc}${fb}\n\n当前为【${stage.label} 修复阶段】：请在同一工单分支/工作区针对上述意见完成修复并复跑验证。`;
}
