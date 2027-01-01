/**
 * @file 定义会话时间线可重放的有序变更。
 * @implementation 校验每页连续序列，并对正文或思考的变更校验完整候选实体及其预算。
 * @updated 2027-01-01T09:44:53+08:00
 */
import { z } from 'zod';
import { transcriptJsonBytes, transcriptLimits } from './bounds.js';
import {
  transcriptGenerationFields,
  transcriptIdSchema,
  transcriptNumberQuerySchema,
  transcriptReadRequestFields,
  transcriptResponseFields,
  transcriptRevisionSchema,
} from './identity.js';
import {
  transcriptEntrySchema,
  transcriptTextSchema,
  type TranscriptEntry,
  type TranscriptText,
} from './projection.js';

const seq = z.int().positive();
const entryId = transcriptIdSchema;
const target = z.enum(['message', 'thinking']);
const transcriptChangeSchema = z
  .discriminatedUnion('type', [
    z.looseObject({
      type: z.literal('upsert'),
      seq,
      entry: transcriptEntrySchema,
    }),
    z.looseObject({ type: z.literal('remove'), seq, entryId }),
    z.looseObject({
      type: z.literal('text.append'),
      seq,
      entryId,
      target,
      baseRevision: transcriptRevisionSchema,
      start: transcriptRevisionSchema,
      text: z.string().min(1),
    }),
    z.looseObject({
      type: z.literal('text.replace'),
      seq,
      entryId,
      target,
      text: transcriptTextSchema,
    }),
  ])
  .refine((change) => {
    if (change.type === 'upsert' && change.entry.revision !== change.seq) return false;
    if (change.type === 'text.append' && change.baseRevision >= change.seq) return false;
    if (
      change.type === 'text.replace' &&
      transcriptJsonBytes(change.text) > transcriptLimits.entryBytes
    )
      return false;
    return transcriptJsonBytes(change) <= transcriptLimits.changeBytes;
  });

export const transcriptChangesQuerySchema = z.object({
  ...transcriptReadRequestFields,
  ...transcriptGenerationFields,
  after: transcriptNumberQuerySchema,
});

export const transcriptChangesSchema = z
  .looseObject({
    ...transcriptResponseFields,
    after: transcriptRevisionSchema,
    through: transcriptRevisionSchema,
    changes: z.array(transcriptChangeSchema).max(transcriptLimits.changes.entries),
    hasMore: z.boolean(),
  })
  .refine((page) => {
    if (page.changes.length === 0 && page.hasMore) return false;
    if (page.through - page.after !== page.changes.length) return false;
    if (!page.changes.every((change, index) => change.seq === page.after + index + 1)) return false;
    return transcriptJsonBytes(page) <= transcriptLimits.changes.bytes;
  });

export type TranscriptChange = z.infer<typeof transcriptChangeSchema>;
export type TranscriptChanges = z.infer<typeof transcriptChangesSchema>;

export function applyTranscriptTextChange(
  entry: TranscriptEntry,
  change: Extract<TranscriptChange, { type: 'text.append' | 'text.replace' }>,
) {
  if (entry.id !== change.entryId || entry.kind !== change.target) {
    return { status: 'rebuild' } as const;
  }
  if (entry.revision >= change.seq) return { status: 'stale' } as const;

  let text: TranscriptText;
  if (change.type === 'text.append') {
    if (
      entry.text.format !== 'inline' ||
      entry.revision !== change.baseRevision ||
      entry.text.text.length !== change.start
    ) {
      return { status: 'rebuild' } as const;
    }
    text = { ...entry.text, text: entry.text.text + change.text };
  } else {
    text = change.text;
  }

  const result = transcriptEntrySchema.safeParse({ ...entry, revision: change.seq, text });
  return result.success
    ? ({ status: 'apply', entry: result.data } as const)
    : ({ status: 'rebuild' } as const);
}
