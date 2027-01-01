/**
 * @file 约束受控会话工厂与每轮独占的驱动端口。
 * @implementation 输入、回执及能力从跨引擎协议推导。工具域身份、审批与进程清理由可信宿主和驱动分别负责。
 * @updated 2027-01-01T20:35:00+08:00
 */
import type { z } from 'zod';
import type {
  engineBindingSchema,
  engineCapabilitiesSchema,
  engineInputSchema,
  engineApprovalReplySchema,
  EngineEvent,
} from '#shared/sessions/interop/index.js';
import type { Run } from '#shared/types.js';
import type { Approve, DispatchHost } from '#server/modules/runs/capabilities/dispatch/types.js';
import type { RunMcpToolHost } from '#server/modules/runs/mcp-tools/types.js';

export type Binding = z.infer<typeof engineBindingSchema>;
type Input = z.infer<typeof engineInputSchema>;
type Approval = z.infer<typeof engineApprovalReplySchema>;
export type Request = Extract<EngineEvent['payload'], { type: 'approval.request' }>;

export interface EngineSession {
  binding: Binding;
  capabilities: z.infer<typeof engineCapabilitiesSchema>;
  run(runId: string, input: Input, signal: AbortSignal): AsyncIterable<EngineEvent>;
  stopChild?(threadId: string, itemId: string): Promise<void>;
  steer?(input: Input): Promise<void>;
  // Only the trusted driver can attest the native request type and scope.
  prepareApproval?(request: Request): 'command' | 'mcp' | undefined;
  reply(answer: Approval): boolean;
  close(): Promise<void>;
}

export interface EngineContext {
  binding: Binding;
  run: Run;
  workingDirectory: string;
  signal: AbortSignal;
  verifyCurrent(): void;
  verifyDispatch(): Promise<void>;
  host: Pick<
    DispatchHost,
    | 'signal'
    | 'workingDirectory'
    | 'permissions'
    | 'recorder'
    | 'event'
    | 'getCurrentRun'
    | 'permissionStatus'
  >;
  toolHost(approve: Approve): RunMcpToolHost;
}
export type EngineFactory = (context: EngineContext) => Promise<EngineSession>;
export type EngineFactories = Readonly<
  Partial<Record<Exclude<Binding['engine'], 'claude'>, EngineFactory>>
>;
