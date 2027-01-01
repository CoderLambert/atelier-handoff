/**
 * @file 为单个活动 Codex 轮次关联命令、文件及 MCP 审批。
 * @implementation 按完整运行归属和原生请求类型投影审批。受控连接只对主线程中唯一匹配的 MCP 项目授予单次调用权。审批类型绑定原始摘要和操作。
 * @updated 2027-01-01T19:35:00+08:00
 */
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import {
  engineApprovalReplySchema,
  type EngineEvent,
  type EngineTurn,
} from '#shared/sessions/interop/index.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import type { CodexMessage } from '#server/infra/agent/codex/transport.js';
import type { CodexTurnAuthority } from './authority.js';
import { nativeId, type Approval, type Transport } from './types.js';

const approvalContext = {
  threadId: nativeId,
  turnId: nativeId,
  itemId: nativeId,
  startedAtMs: z.int().optional(),
  reason: z.string().nullish(),
};
// A bare accept only applies to the exact command. Reject unknown extensions instead
// of stripping permissions, other execution environments or a truncated command.
const commandApproval = z.strictObject({
  ...approvalContext,
  kind: z.literal('command').optional(),
  command: z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => Boolean(value.trim())),
  cwd: z.string().refine(isAbsolute),
  environmentId: z.literal('local').nullish(),
  approvalId: nativeId.nullish(),
  additionalPermissions: z.null().optional(),
  networkApprovalContext: z.null().optional(),
  proposedNetworkPolicyAmendments: z.null().optional(),
  // These are display hints and optional alternatives. Never return a policy amendment.
  commandActions: z.array(z.unknown()).nullish(),
  proposedExecpolicyAmendment: z.array(z.string()).nullish(),
  availableDecisions: z
    .array(z.unknown())
    .refine((choices) => choices.includes('accept'))
    .nullish(),
});
const fileApproval = z.strictObject({ ...approvalContext, grantRoot: z.null().optional() });
const elicitation = z.object({
  serverName: z.string().min(1),
  message: z.string().min(1),
  mode: z.literal('form'),
  _meta: z
    .object({ tool_name: nativeId.optional(), tool_params: z.unknown().optional() })
    .nullish(),
  requestedSchema: z.object({
    type: z.literal('object'),
    properties: z.record(z.string(), z.unknown()),
    required: z.array(z.string()).optional(),
  }),
});
type Pending = {
  itemId: string;
  summary: string;
  isMcp: boolean;
  respond: (allow: boolean) => void;
  scope: ResourceScope;
};
function key(id: string | number) {
  return typeof id === 'number' ? 'n' + id : 's' + encodeURIComponent(id);
}

export function rejectRequest(transport: Transport, message: CodexMessage) {
  const { method, id } = message;
  if (id === undefined) return;
  if (method === 'mcpServer/elicitation/request')
    transport.send({ id, result: { action: 'decline', content: null, _meta: null } });
  else if (method === 'item/permissions/requestApproval')
    transport.send({ id, result: { permissions: {}, scope: 'turn' } });
  else if (
    method === 'item/commandExecution/requestApproval' ||
    method === 'item/fileChange/requestApproval'
  )
    transport.send({ id, result: { decision: 'decline' } });
  else transport.send({ id, error: { code: -32601, message: 'Unsupported server request' } });
}
export function createApprovals(
  transport: Transport,
  route: EngineTurn,
  emit: (payload: EngineEvent['payload']) => void,
  files: ReadonlyMap<string, string>,
  authority?: CodexTurnAuthority,
) {
  const waiting = new Map<string, Pending>();
  const seen = new Set<string>();
  function forget(requestId: string) {
    waiting.get(requestId)?.scope.dispose();
    waiting.delete(requestId);
  }
  function request(message: CodexMessage) {
    const { method, id, params } = message;
    if (id === undefined) return;
    const requestId = key(id);
    if (seen.has(requestId) || seen.size >= 1024 || requestId.length > 500)
      throw new Error('invalid_request_id');
    seen.add(requestId);
    const isMcp = method === 'mcpServer/elicitation/request';
    let itemId: string;
    let summary: string;
    if (isMcp) {
      const result = elicitation.safeParse(params);
      // The shared reply has no form values. Never invent input or accept an URL on the user's behalf.
      if (
        !result.success ||
        Object.keys(result.data.requestedSchema.properties).length ||
        result.data.requestedSchema.required?.length
      )
        return rejectRequest(transport, message);
      const matched = authority?.request(requestId, params);
      if (authority && !matched) return rejectRequest(transport, message);
      itemId = matched ?? 'mcp-' + requestId;
      summary =
        result.data.serverName +
        ': ' +
        (matched ? result.data._meta?.tool_name : result.data.message);
      if (result.data._meta?.tool_params !== undefined)
        summary += '\n' + JSON.stringify(result.data._meta.tool_params);
    } else if (method === 'item/commandExecution/requestApproval') {
      const result = commandApproval.safeParse(params);
      if (!result.success) return rejectRequest(transport, message);
      const { command, cwd, reason } = result.data;
      if (/[\p{Cc}\p{Cf}]/u.test(command + cwd)) return rejectRequest(transport, message);
      itemId = result.data.itemId;
      summary = ['command', cwd, command, reason].filter(Boolean).join('\n');
    } else if (method === 'item/fileChange/requestApproval') {
      const result = fileApproval.safeParse(params);
      if (!result.success) return rejectRequest(transport, message);
      itemId = result.data.itemId;
      const paths = files.get(itemId);
      if (!paths) return rejectRequest(transport, message);
      summary = [method, paths, result.data.reason].filter(Boolean).join('\n');
    } else return rejectRequest(transport, message);
    // A hidden suffix or redacted argument cannot be authorized from the displayed summary.
    if (
      summary.length > 4096 ||
      waiting.size >= 32 ||
      redactSecrets(summary, 'checkpoint') !== summary
    )
      return rejectRequest(transport, message);
    const scope = new ResourceScope();
    const respond = (allow: boolean) => {
      forget(requestId);
      if (isMcp) authority?.resolve(requestId, allow);
      if (!allow) return rejectRequest(transport, message);
      transport.send({
        id,
        result: isMcp ? { action: 'accept', content: {}, _meta: null } : { decision: 'accept' },
      });
    };
    waiting.set(requestId, { itemId, respond, scope, summary, isMcp });
    scope.setTimeout(() => {
      try {
        respond(false);
        emit({ type: 'warning', message: 'approval_timeout' });
      } catch {
        void transport.close('approval_reply_failed');
      }
    }, 120000);
    emit({
      type: 'approval.request',
      requestId,
      itemId,
      origin: 'native',
      summary,
    });
  }
  return {
    request,
    approvalKind(id: string, itemId: string, summary: string): 'mcp' | 'command' | undefined {
      const entry = waiting.get(id);
      if (!entry || entry.itemId !== itemId || entry.summary !== summary) return;
      if (!entry.isMcp) return 'command';
      if (authority?.pending(id, itemId)) return 'mcp';
    },
    reply(value: Approval) {
      const parsed = engineApprovalReplySchema.safeParse(value);
      if (!parsed.success) return false;
      const answer = parsed.data;
      const entry = waiting.get(answer.requestId);
      if (
        !entry ||
        entry.itemId !== answer.itemId ||
        answer.origin !== 'native' ||
        answer.turnId !== route.turnId ||
        answer.generation !== route.generation ||
        answer.sessionId !== route.sessionId ||
        answer.runId !== route.runId
      )
        return false;
      entry.respond(answer.decision === 'allow');
      return true;
    },
    resolved(id: string | number) {
      forget(key(id));
    },
    clear() {
      for (const id of waiting.keys()) forget(id);
    },
  };
}
