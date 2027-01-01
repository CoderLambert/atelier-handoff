/**
 * @file 提供原生子代理目录、预览和项目文件管理的类型化客户端。
 * @implementation 统一经 api 传输并按操作校验响应内容及项目预览边界。
 * @updated 2027-01-02T02:12:00+08:00
 */
import { z } from 'zod';
import { draftRequestSchema } from '@shared/subagents/draft';
import {
  subagentCreationPreviewSchema,
  subagentApplyRequestSchema,
  subagentApplyResponseSchema,
} from '@shared/subagents/creation';
import { subagentCatalogResponseSchema } from '@shared/subagents/schema';
import {
  subagentManageRequestSchema,
  subagentManageResponseSchema,
  type SubagentManageRequest,
} from '@shared/subagents/manage';
import { api } from './client';

export type DraftInput = z.infer<typeof draftRequestSchema>;
export type DraftPreview = z.infer<typeof subagentCreationPreviewSchema>;

const endpoint = (id: string) => `/api/projects/${encodeURIComponent(id)}/subagents`;
export function projectSubagents(id: string, mode: 'readonly' | 'edit', signal: AbortSignal) {
  return api(`${endpoint(id)}?mode=${mode}`, {
    signal,
    schema: subagentCatalogResponseSchema.refine(
      (value) => value.projectId === id && value.mode === mode,
    ),
  });
}
export function previewDraft(id: string, input: DraftInput, signal: AbortSignal) {
  const target = `${input.scope === 'user' ? '~/' : ''}.claude/agents/${input.file}`;
  return api(`${endpoint(id)}/preview?mode=edit`, {
    method: 'POST',
    signal,
    body: draftRequestSchema.parse(input),
    schema: subagentCreationPreviewSchema.refine(
      (value) =>
        value.target === target &&
        (!value.confirmationId ||
          subagentApplyRequestSchema.shape.digest.safeParse(value.digest).success) &&
        value.markdown.length > 0 &&
        (input.draft.kind === 'markdown'
          ? value.markdown === input.draft.markdown
          : value.name === input.draft.name),
    ),
  });
}
export function applyDraft(
  id: string,
  input: DraftInput,
  digest: string,
  confirmationId: string,
  signal: AbortSignal,
) {
  return api(`${endpoint(id)}/apply?mode=edit`, {
    method: 'POST',
    signal,
    body: subagentApplyRequestSchema.parse({ input, digest, confirmationId, confirmed: true }),
    schema: subagentApplyResponseSchema.refine(
      (value) => value.target === `.claude/agents/${input.file}`,
    ),
  });
}

export function manageSubagent(id: string, input: SubagentManageRequest, signal: AbortSignal) {
  return api(`${endpoint(id)}/manage?mode=edit`, {
    method: 'POST',
    signal,
    body: subagentManageRequestSchema.parse(input),
    schema: subagentManageResponseSchema.refine((value) => {
      if (input.action === 'read')
        return (
          Boolean(value.version) && value.markdown.length > 0 && value.withdrawal !== undefined
        );
      if (input.action === 'update') return value.markdown === input.markdown;
      return true;
    }),
  });
}

export function setRoleDelegation(
  projectId: string,
  item: { id: string; version: string },
  enabled: boolean,
) {
  return api(endpoint(projectId) + '/auto?mode=edit', {
    method: 'POST',
    body: { id: item.id, version: item.version, enabled, confirmed: true },
    schema: z.object({ enabled: z.literal(enabled) }),
  });
}
