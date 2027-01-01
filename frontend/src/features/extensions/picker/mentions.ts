/**
 * @file 提供输入器与历史渲染使用的角色引用规则。
 * @implementation 复用与运行装配一致的共享文本解析，保留原输入器模块接口。
 * @updated 2026-12-31T23:10:00+08:00
 */
export {
  agentMentions,
  inCode,
  isAgentsCommand,
  messageQuoteLines,
} from '@shared/subagents/mentions';
