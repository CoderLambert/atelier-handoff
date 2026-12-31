/**
 * @file 把绑定和委派输入转换成可持久化的领域值。
 * @implementation 仅接收严格契约，逐字段拒绝已知凭据，限制版本化信封预算并核对磁盘行与信封归属。
 * @updated 2027-01-01T02:32:42+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { delegationEnvelopeSchema } from '#shared/sessions/interop/index.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { messages } from '#server/db/schema/interop/tables.js';
import type { Envelope, Task } from '#server/modules/sessions/interop/types.js';

function sensitive(value: unknown): boolean {
  if (typeof value === 'string')
    return (
      redactSecrets(value, 'checkpoint') !== value || /\b(?:token|cookie)\s*[:=]/iu.test(value)
    );
  return value !== null && typeof value === 'object' && Object.values(value).some(sensitive);
}

// Never propagate parser details containing transport keys or a corrupt JSON fragment.
export function validated<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success || sensitive(result.data))
    throw new AppError('INVALID_INTEROP_RECORD', '协作记录无效或包含敏感信息。', 400);
  return result.data;
}

const payloadSchema = z.strictObject({ version: z.literal(1), envelope: delegationEnvelopeSchema });
export function encodeEnvelope(envelope: Envelope) {
  const encoded = JSON.stringify({ version: 1, envelope });
  if (Buffer.byteLength(encoded) > 65536)
    throw new AppError('INTEROP_MESSAGE_TOO_LARGE', '协作消息超过长度限制。', 400);
  return encoded;
}

export function decodeMessage(row: typeof messages.$inferSelect, task: Task) {
  try {
    const { envelope } = validated(payloadSchema, JSON.parse(row.envelopeJson));
    const { sourceSessionId: from, targetSessionId: to } = row;
    if (
      row.taskId === task.taskId &&
      task.projectId === envelope.projectId &&
      ((from === task.sourceSessionId && to === task.targetSessionId) ||
        (from === task.targetSessionId && to === task.sourceSessionId)) &&
      row.taskId === envelope.taskId &&
      row.messageId === envelope.messageId &&
      from === envelope.from.sessionId &&
      to === envelope.to.sessionId &&
      envelope.deadline === task.deadline
    )
      return {
        seq: z.int().positive().parse(row.seq),
        createdAt: z.iso.datetime().parse(row.createdAt),
        claimedAt: z.iso.datetime().nullable().parse(row.claimedAt),
        envelope,
      };
  } catch {
    // Report a single sanitized corruption error for schema, JSON and ownership failures.
  }
  throw new AppError('INVALID_STORED_RECORD', '协作消息格式或归属异常。', 500);
}
