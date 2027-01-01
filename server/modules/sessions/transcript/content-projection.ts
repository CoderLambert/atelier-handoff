/**
 * @file 生成会话时间线和工具详情的大文本引用。
 * @implementation 标识只描述权威来源和字段；读取时须核验投影、权限与修订。
 * @updated 2027-01-01T13:00:00+08:00
 */
import { createHash } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import { z } from 'zod';
import { transcriptJsonBytes, transcriptLimits } from '#shared/sessions/performance/bounds.js';
import { transcriptIdSchema } from '#shared/sessions/performance/identity.js';
import type { TranscriptText } from '#shared/sessions/performance/projection.js';

const toolSection = z.enum(['input', 'command', 'output']);
const permissionSection = z.enum([
  'command',
  'permission-before',
  'permission-after',
  'permission-diff',
  'permission-reason',
]);
const textSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['message', 'inherited']), id: transcriptIdSchema }),
  z.object({ kind: z.literal('thinking'), id: transcriptIdSchema, order: z.int().positive() }),
  z.object({
    kind: z.enum(['task', 'plan-review']),
    id: transcriptIdSchema,
    key: transcriptIdSchema,
  }),
  z.object({ kind: z.literal('tool'), id: transcriptIdSchema, field: toolSection }),
  z.object({ kind: z.literal('permission'), id: transcriptIdSchema, field: permissionSection }),
]);
export type TranscriptTextSource = z.infer<typeof textSourceSchema>;
export type TranscriptPermissionTextField = z.infer<typeof permissionSection>;

export function splitsSurrogatePair(text: string, offset: number): boolean {
  const left = text.charCodeAt(offset - 1);
  const right = text.charCodeAt(offset);
  return left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff;
}

export function transcriptTextPreview(text: string, limit = 128): string {
  return text.slice(0, limit - Number(splitsSurrogatePair(text, limit)));
}

export function transcriptTaskContentKey(key: string): string {
  return createHash('sha256').update(key, 'utf16le').digest('base64url');
}

export function transcriptPlanKey(kind: 'live' | 'proposal', revision: string) {
  return transcriptTaskContentKey(kind + ':' + revision);
}

function contentId(source: TranscriptTextSource): string {
  const suffix =
    'key' in source
      ? source.key
      : 'field' in source
        ? source.field
        : 'order' in source
          ? source.order
          : '';
  return `${source.kind}.${source.id.length}.${source.id}${suffix}`;
}

export function parseTranscriptTextSource(value: string): TranscriptTextSource | undefined {
  const header = /^([a-z-]+)\.([1-9][0-9]{0,3})\./u.exec(value);
  if (!header) return;
  const end = header[0].length + Number(header[2]);
  if (end > value.length) return;
  const suffix = value.slice(end);
  const kind = header[1];
  const source = textSourceSchema.safeParse({
    kind,
    id: value.slice(header[0].length, end),
    field: suffix,
    key: suffix,
    order: Number(suffix),
  });
  return source.success && contentId(source.data) === value ? source.data : undefined;
}

export function projectTranscriptReference(
  source: TranscriptTextSource,
  revision: number,
  text: string,
  utf16Length = text.length,
): TranscriptText {
  const id = contentId(
    source.kind === 'task' ? { ...source, key: transcriptTaskContentKey(source.key) } : source,
  );
  if (id.length > transcriptLimits.cursorCharacters)
    throw new AppError('INVALID_STORED_RECORD', '会话内容标识超出预算。', 500);
  return {
    format: 'reference',
    contentId: id,
    revision,
    preview: transcriptTextPreview(text, Math.min(128, utf16Length)),
    utf16Length,
  };
}

export function projectTranscriptText(
  text: string,
  source: TranscriptTextSource,
  revision: number,
  inlineBytes = 8 * 1024,
): TranscriptText {
  return text.length <= inlineBytes && transcriptJsonBytes(text) <= inlineBytes
    ? { format: 'inline', text }
    : projectTranscriptReference(source, revision, text);
}
