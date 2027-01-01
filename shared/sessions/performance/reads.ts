/**
 * @file 定义会话首屏、反向历史、工具详情索引及分段内容的读取契约。
 * @implementation 历史位置绑定会话范围、轮次与视图，工具详情和大正文独立有界读取。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { z } from 'zod';
import { transcriptJsonBytes, transcriptLimits } from './bounds.js';
import {
  isSameTranscriptScope,
  transcriptCursorSchema,
  transcriptGenerationFields,
  transcriptIdSchema,
  transcriptNumberQuerySchema,
  transcriptReadRequestFields,
  transcriptResponseFields,
  transcriptRevisionSchema,
  type TranscriptScope,
} from './identity.js';
import { transcriptEntrySchema, transcriptTextSchema } from './projection.js';

const transcriptViewSchema = z.enum(['timeline', 'controls']);

export const transcriptPageQuerySchema = z
  .object({
    ...transcriptReadRequestFields,
    runId: transcriptIdSchema.optional(),
    view: transcriptViewSchema.optional(),
    before: transcriptCursorSchema.optional(),
    after: transcriptCursorSchema.optional(),
    messageId: transcriptIdSchema.optional(),
  })
  .refine((query) => [query.before, query.after, query.messageId].filter(Boolean).length <= 1)
  .refine((query) => query.view !== 'controls' || query.messageId === undefined);

const transcriptHistoryCursorPayloadSchema = z.object({
  scope: transcriptResponseFields.scope,
  runId: transcriptIdSchema.nullable(),
  view: transcriptViewSchema,
  position: z.int().positive(),
});

export function readTranscriptHistoryPosition(
  verifiedPayload: unknown,
  authorizedScope: TranscriptScope,
  query: Pick<z.infer<typeof transcriptPageQuerySchema>, 'runId' | 'view'>,
): number | undefined {
  const cursor = transcriptHistoryCursorPayloadSchema.safeParse(verifiedPayload);
  if (
    !cursor.success ||
    !isSameTranscriptScope(cursor.data.scope, authorizedScope) ||
    cursor.data.runId !== (query.runId ?? null) ||
    cursor.data.view !== (query.view ?? 'timeline')
  ) {
    return undefined;
  }
  return cursor.data.position;
}

export const transcriptPageSchema = z
  .looseObject({
    ...transcriptResponseFields,
    watermark: transcriptRevisionSchema,
    entries: z.array(transcriptEntrySchema).max(transcriptLimits.page.entries),
    nextBefore: transcriptCursorSchema.nullable(),
    nextAfter: transcriptCursorSchema.nullable(),
  })
  .refine(
    (page) => (page.nextBefore === null && page.nextAfter === null) || page.entries.length > 0,
  )
  .refine((page) => {
    let lastPosition = 0;
    const seen = new Set<string>();
    for (const entry of page.entries) {
      if (entry.position <= lastPosition || entry.revision > page.watermark || seen.has(entry.id))
        return false;
      lastPosition = entry.position;
      seen.add(entry.id);
    }
    return transcriptJsonBytes(page) <= transcriptLimits.page.bytes;
  });

export const transcriptToolDetailQuerySchema = z.object({
  ...transcriptReadRequestFields,
  permissionId: transcriptIdSchema.optional(),
});

export const transcriptPermissionDecisionSchema = z.object({
  decision: z.enum(['allow', 'deny']),
  version: z.uuid(),
});

const toolSectionSchema = z.looseObject({
  kind: z.enum([
    'input',
    'command',
    'output',
    'permission-before',
    'permission-after',
    'permission-diff',
    'permission-reason',
  ]),
  content: transcriptTextSchema,
});

export const transcriptToolDetailSchema = z
  .looseObject({
    ...transcriptResponseFields,
    toolCallId: transcriptIdSchema,
    permission: z
      .strictObject({
        id: transcriptIdSchema,
        decisionVersion: z.uuid(),
        path: z.string().max(1024).optional(),
      })
      .optional(),
    revision: transcriptRevisionSchema,
    sections: z.array(toolSectionSchema).max(transcriptLimits.toolDetail.sections),
  })
  .refine(
    (detail) => new Set(detail.sections.map(({ kind }) => kind)).size === detail.sections.length,
  )
  .refine((detail) => transcriptJsonBytes(detail) <= transcriptLimits.toolDetail.bytes);

export const transcriptToolMediaQuerySchema = z.object({
  ...transcriptReadRequestFields,
  ...transcriptGenerationFields,
  revision: transcriptNumberQuerySchema,
  view: z.enum(['image', 'bash-log']),
});

export const transcriptContentQuerySchema = z.object({
  ...transcriptReadRequestFields,
  ...transcriptGenerationFields,
  revision: transcriptNumberQuerySchema,
  offset: transcriptNumberQuerySchema.optional(),
});

export const transcriptContentPageSchema = z
  .looseObject({
    ...transcriptResponseFields,
    contentId: transcriptCursorSchema,
    revision: transcriptRevisionSchema,
    offset: transcriptRevisionSchema,
    utf16Length: transcriptRevisionSchema,
    text: z.string(),
    nextOffset: transcriptRevisionSchema.nullable(),
  })
  .refine((page) => {
    const end = page.offset + page.text.length;
    return page.nextOffset === null
      ? end === page.utf16Length
      : page.text.length > 0 && page.nextOffset === end && end < page.utf16Length;
  })
  .refine((page) => transcriptJsonBytes(page) <= transcriptLimits.contentBytes);

export type TranscriptPage = z.infer<typeof transcriptPageSchema>;
export type TranscriptToolDetail = z.infer<typeof transcriptToolDetailSchema>;
export type TranscriptContentPage = z.infer<typeof transcriptContentPageSchema>;

export function isTranscriptContentContinuation(
  previous: TranscriptContentPage,
  next: TranscriptContentPage,
): boolean {
  return (
    previous.nextOffset === next.offset &&
    previous.contentId === next.contentId &&
    previous.revision === next.revision &&
    previous.utf16Length === next.utf16Length &&
    isSameTranscriptScope(previous.scope, next.scope) &&
    !(/[\uD800-\uDBFF]$/.test(previous.text) && /^[\uDC00-\uDFFF]/.test(next.text))
  );
}
