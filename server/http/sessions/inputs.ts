/**
 * @file 解析会话创建和草稿更新请求。
 * @implementation 分别校验创建时的会话记忆停用与已有会话草稿的本轮选择，限制草稿编号和智能体组合。
 * @updated 2027-01-01T19:34:27+08:00
 */
import { codexPreferencesSchema } from '#shared/sessions/interop/codex.js';
import { z } from 'zod';
import { composerTextLimit, messageQuotesSchema } from '#shared/sessions/message-quotes.js';
import { composerReferencesSchema } from '#shared/sessions/composer-references.js';
import { approvalModeSchema, reasoningEfforts } from '#shared/types.js';
import { extensionSelections } from '#server/infra/skills/extensions.js';
import { gatewayModelId } from '#server/modules/gateway/index.js';
import { executorSchema } from '#server/modules/runs/index.js';

const draftSchema = z
  .object({
    text: z.string().max(composerTextLimit),
    messageQuotes: messageQuotesSchema.optional(),
    memoryPause: z.literal('turn').optional(),
    composerReferences: composerReferencesSchema.optional(),
    mode: z.enum(['readonly', 'edit']),
    model: gatewayModelId.optional(),
    ...codexPreferencesSchema.shape,
    effort: z.enum(reasoningEfforts).optional(),
    approvalMode: approvalModeSchema.optional(),
    executionPreference: executorSchema.optional(),
    contextPaths: z.array(z.string().max(1000)).max(30),
    attachmentIds: z.array(z.string().uuid()).max(20),
    extensionSelections: extensionSelections.optional(),
    advisorId: z.string().min(1).max(100).optional(),
  })
  .refine((draft) => !draft.approvalMode || draft.mode === 'edit', '自动化草稿须允许修改。');

export const sessionCreateInput = z
  .object({
    projectId: z.string().uuid().nullable().optional(),
    agentRevisionId: z.string().uuid().optional(),
    draftId: z.uuidv4().optional(),
    memoryDisabled: z.literal(true).optional(),
  })
  .refine((input) => !input.draftId || !input.agentRevisionId)
  .refine((input) => Boolean(input.projectId) || !input.agentRevisionId);
export const sessionUpdateInput = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  status: z.enum(['active', 'archived']).optional(),
  draft: draftSchema.optional(),
});
