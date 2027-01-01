/**
 * @file 定义单个可信连接与工具派发器的服务端端口。
 * @implementation 在可信端注入连接、工具授权、只读目标回信资格与独立审批，不接收模型声明的角色。
 * @updated 2027-01-01T03:22:44+08:00
 */
import { z } from 'zod';
import { engineBindingSchema, identifier } from '#shared/sessions/interop/binding.js';
import type { Permission, Run } from '#shared/run/types.js';
import type { ToolDescriptor, toolRequestSchema } from '#shared/tools/interop/types.js';
import type { PermissionService, RequestedOperation } from '#server/infra/agent/permissions.js';
import type { createToolCallRecorder } from '#server/modules/runs/tools/call-recorder.js';
import type { ToolExecutionContext } from '../contract/types.js';

export const connectionSchema = engineBindingSchema
  .pick({ sessionId: true, engine: true, scope: true, generation: true })
  .extend({
    runId: identifier,
    actor: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('main') }),
      z.strictObject({ kind: z.literal('subagent'), subagentId: identifier }),
      z.strictObject({ kind: z.literal('unknown') }),
    ]),
  });
export type Connection = z.infer<typeof connectionSchema>;
export type Request = z.infer<typeof toolRequestSchema>;
export const receiptSchema = z.strictObject({
  toolCallId: identifier,
  status: z.enum(['succeeded', 'denied', 'canceled', 'timed_out', 'failed', 'unknown']),
  summary: z.string(),
  truncated: z.boolean(),
  sourceTruncated: z.boolean(),
  page: z.strictObject({ toolCallId: identifier, offset: z.int().nonnegative() }).optional(),
});
export type Receipt = z.infer<typeof receiptSchema>;
export interface Binding {
  readonly descriptor: ToolDescriptor;
  parseArguments(input: unknown): Record<string, unknown>;
  handler(args: Record<string, unknown>, context: ToolExecutionContext): Promise<unknown>;
}
export type Approve = (operation: RequestedOperation, signal: AbortSignal) => Promise<Permission>;

export interface DispatchHost {
  readonly signal: AbortSignal;
  readonly timeoutMs?: number;
  readonly maxRequests?: number;
  readonly workingDirectory: string;
  readonly permissions: Pick<PermissionService, 'request'>;
  readonly recorder: Pick<
    ReturnType<typeof createToolCallRecorder>,
    'createTool' | 'finishTool' | 'pagedOutputIds'
  >;
  event(type: string, payload: Record<string, unknown>): void;
  /** Resolve from the authenticated connection, never from the model request. */
  resolve(): unknown;
  getCurrentRun(): Run;
  permissionStatus(toolCallId: string): Permission['status'] | undefined;
  /** Pass approve to the existing RunMcpToolHost for tools with domain-specific approval. */
  tools(approve: Approve): ReadonlyMap<string, Binding>;
  /** Return the currently authorized descriptor (including live plugin digest), or nothing on revocation. */
  authorize(tool: ToolDescriptor, context: ToolExecutionContext): ToolDescriptor | undefined;
  /** Validate paths/worktree and return a stable baseline for the target, e.g. attachment generation. */
  verifyTarget(
    tool: ToolDescriptor,
    args: Record<string, unknown>,
    context: ToolExecutionContext,
  ): Promise<string>;
  /** True only for the main thread of the current confirmed read-only delegation. */
  hasReplyGrant?(): boolean;
  /** Only select 'handler' for audited tools that already enforce host.approve before their side effect. */
  prepareApproval?(
    tool: ToolDescriptor,
    args: Record<string, unknown>,
    context: ToolExecutionContext,
  ): Omit<RequestedOperation, 'toolCallId'> | 'handler' | undefined;
}
