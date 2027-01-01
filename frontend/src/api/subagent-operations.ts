/**
 * @file 调用项目内的只读子代理业务操作。
 * @implementation 双向校验共享协议，拒绝操作、对象版本不匹配或取消后才返回的响应。
 * @updated 2026-12-31T22:57:00+08:00
 */
import {
  subagentOperationInputSchema,
  subagentOperationResultSchema,
  type SubagentOperationInput,
} from '@shared/subagents/operations';
import { api } from './client';

export class ExpiredOperationError extends Error {}
export class InvalidOperationInputError extends Error {}

export async function invokeSubagentOperation(
  projectId: string,
  request: SubagentOperationInput,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const input = subagentOperationInputSchema.safeParse(request);
  if (!projectId || !input.success) throw new InvalidOperationInputError();
  const result = await api(`/api/projects/${encodeURIComponent(projectId)}/subagents/invoke`, {
    method: 'POST',
    body: input.data,
    signal,
    schema: subagentOperationResultSchema,
  });
  signal.throwIfAborted();
  if (
    result.operationId !== input.data.operationId ||
    result.objectVersion !== input.data.objectVersion
  ) {
    throw new ExpiredOperationError();
  }
  return result;
}
