/**
 * @file 定义同项目协作的受控输入与可信宿主端口。
 * @implementation 工具只接收可信主运行端口、审批回调及信封输入，按工作区作用域绑定身份。
 * @updated 2027-01-01T03:22:44+08:00
 */
import type { Run } from '#shared/types.js';
import type { ToolExecutionContext } from '../capabilities/contract/types.js';
import { z } from 'zod';
import { delegationEnvelopeSchema } from '#shared/sessions/interop/index.js';
import type { Store } from '#server/store.js';
import type { Connection, Approve } from '#server/modules/runs/capabilities/dispatch/types.js';

const envelope = delegationEnvelopeSchema.shape;
const payload = {
  messageId: envelope.messageId,
  summary: envelope.summary.max(4096),
  artifactIds: envelope.artifactIds.max(12).default([]),
  filePaths: envelope.filePaths,
};
const ref = z.strictObject({ taskId: z.uuid() });
export const collaborationInputs = {
  list: z.strictObject({}),
  delegate: z.strictObject({
    ...payload,
    targetSessionId: envelope.to.shape.sessionId,
    deadline: envelope.deadline,
  }),
  send: ref.extend({ ...payload, replyTo: envelope.replyTo }),
  status: ref,
  wait: ref.extend({ timeoutMs: z.int().min(1).max(30000).default(10000) }),
  result: ref.extend({ after: z.int().nonnegative().default(0) }),
  cancel: ref,
};
export type Action = keyof typeof collaborationInputs;
export type Owner = Parameters<Store['interop']['delegation']>[0];
export type Task = NonNullable<ReturnType<Store['interop']['delegation']>>;
export type Envelope = z.infer<typeof delegationEnvelopeSchema>;
type Participant = z.infer<typeof envelope.to>;
export interface CollaborationTools {
  can(action: Action): boolean;
  invoke(
    action: Action,
    args: unknown,
    call: { id: string; verify(): void; signal: AbortSignal; context?: ToolExecutionContext },
  ): Promise<unknown>;
}
export type BindCollaboration = (
  run: Run,
  engine: Connection['engine'],
  approve: Approve,
) => CollaborationTools | undefined;
export interface CollaborationCall {
  resolve(): unknown;
  toolCallId: string;
  signal: AbortSignal;
  approve: Approve;
}
export type Grant = { caller: Connection; peer: Participant; action: Action; content?: Envelope };
