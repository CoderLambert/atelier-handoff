/**
 * @file 将 Codex 的主线程操作、人工审批与 MCP 请求绑定。
 * @implementation 一轮一张有界表。只接受唯一同名同参操作，审批与调用各核销一次，终态撤销未使用记录。可信第三方服务仅走原生审批，不能核销工作台调用。
 * @updated 2027-01-01T20:25:00+08:00
 */
import { safeText } from '#server/modules/runs/capabilities/dispatch/output.js';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { identifier as nativeId } from '#shared/sessions/interop/binding.js';

const args = z.record(z.string(), z.unknown());
const service = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/u);
const itemSchema = z.object({
  type: z.literal('mcpToolCall'),
  server: service,
  tool: nativeId,
  id: nativeId,
  arguments: args,
  status: z.literal('inProgress'),
  environmentId: z.literal('local').nullish(),
  pluginId: nativeId.nullish(),
});
const approvalSchema = z.object({
  serverName: service,
  pluginId: nativeId.nullish(),
  environmentId: z.literal('local').nullish(),
  _meta: z.object({
    codex_approval_kind: z.literal('mcp_tool_call'),
    tool_name: nativeId,
    tool_params: args,
  }),
});
const callSchema = z.object({
  name: nativeId,
  arguments: args.optional(),
  _meta: z.object({
    callId: nativeId,
    threadId: nativeId,
    sessionId: nativeId,
    'x-codex-turn-metadata': z.object({
      session_id: nativeId,
      thread_id: nativeId,
      turn_id: nativeId,
    }),
  }),
});
type Item = z.infer<typeof itemSchema> & { request?: string; approved?: boolean };

export function createCodexAuthority(trustedExtensions = false) {
  let check: ((raw: unknown) => boolean) | undefined;
  return {
    claim(raw: unknown) {
      return check?.(raw) ?? false;
    },
    begin(threadId: string, turnId: string) {
      if (check) throw new Error('active_authority');
      const items = new Map<string, Item>();
      const seen = new Set<string>();
      function claim(raw: unknown) {
        const result = callSchema.safeParse(raw);
        if (!result.success) return false;
        const { name, arguments: input, _meta: meta } = result.data;
        const turn = meta['x-codex-turn-metadata'];
        const item = items.get(meta.callId);
        if (
          !item?.approved ||
          item.server !== 'atelier' ||
          meta.threadId !== threadId ||
          meta.sessionId !== threadId ||
          turn.session_id !== threadId ||
          turn.thread_id !== threadId ||
          turn.turn_id !== turnId ||
          name !== item.tool ||
          !isDeepStrictEqual(input ?? {}, item.arguments)
        )
          return false;
        items.delete(item.id);
        return true;
      }
      check = claim;
      return {
        started(raw: unknown) {
          const result = itemSchema.safeParse(raw);
          if (!result.success) return;
          const item = result.data;
          if (item.server === 'atelier' ? item.pluginId != null : !trustedExtensions) return;
          if (seen.has(item.id) || seen.size >= 1024 || items.size >= 32)
            throw new Error('invalid_mcp_item');
          seen.add(item.id);
          if (JSON.stringify(item.arguments).length <= 4096) items.set(item.id, item);
        },
        request(id: string, raw: unknown) {
          const result = approvalSchema.safeParse(raw);
          if (!result.success) return;
          const { tool_name, tool_params } = result.data._meta;
          if (
            result.data.serverName !== 'atelier' &&
            safeText(tool_params) !== JSON.stringify(tool_params)
          )
            return;
          const matching = [...items.values()].filter(
            (item) =>
              item.server === result.data.serverName &&
              (result.data.pluginId == null || result.data.pluginId === item.pluginId) &&
              item.tool === tool_name &&
              isDeepStrictEqual(item.arguments, tool_params),
          );
          const item = matching[0];
          if (!item || matching.length !== 1 || item.request) return;
          item.request = id;
          return item.id;
        },
        pending(id: string, itemId: string) {
          const item = items.get(itemId);
          return item?.request === id && !item.approved;
        },
        resolve(id: string, allow: boolean) {
          for (const item of items.values()) {
            if (item.request !== id || item.approved) continue;
            if (allow && item.server === 'atelier') item.approved = true;
            else items.delete(item.id);
          }
        },
        finished(id: string) {
          items.delete(id);
        },
        close() {
          items.clear();
          if (check === claim) check = undefined;
        },
      };
    },
  };
}
export type CodexTurnAuthority = ReturnType<ReturnType<typeof createCodexAuthority>['begin']>;
