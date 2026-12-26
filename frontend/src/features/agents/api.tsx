/**
 * @file 兼容导出智能体配置查询与变更 Hook 及纯模型校验。
 * @implementation 从 frontend/src/use-query/agents 与 ./agent-model 重导出对外契约，不包含直接请求逻辑。
 * @updated 2026-12-26T12:20:00-06:00
 */
export { agentEndpoint, agentKeys } from '@/use-query/agents/keys';
export { useAgentMutation } from '@/use-query/agents/use-agent-mutation';
export { agentsQuery, useAgents } from '@/use-query/agents/use-agents';
export {
  agentIssueMessage,
  capabilityLabels,
  capabilityOptions,
  dependencyIssues,
  dependencyRefresh,
  initialConfig,
  mcpReason,
  needsEdit,
  selectableTools,
  skillReason,
  type AgentOperation,
} from './agent-model';
