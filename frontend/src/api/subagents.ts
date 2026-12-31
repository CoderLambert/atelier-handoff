/**
 * @file 提供原生子代理目录、预览与项目确认保存的类型化客户端。
 * @implementation 统一经 api 传输并校验响应和项目边界，仅接受与预览目标一致的保存回执。
 * @updated 2026-12-31T22:23:00+08:00
 */
import type { z } from 'zod';
import { draftRequestSchema } from '@shared/subagents/draft';
import {
  subagentCreationPreviewSchema,
  subagentApplyRequestSchema,
  subagentApplyResponseSchema,
} from '@shared/subagents/creation';
import { subagentCatalogResponseSchema } from '@shared/subagents/schema';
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
