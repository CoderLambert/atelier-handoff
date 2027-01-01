/**
 * @file 为会话时间线签发与验证有界历史游标。
 * @implementation 用运行时密钥把位置与授权范围、投影代次及查询视图绑定，校验不依赖边界记录继续存在。
 * @updated 2027-01-01T13:00:00+08:00
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { z } from 'zod';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import {
  readTranscriptHistoryPosition,
  type transcriptPageQuerySchema,
} from '#shared/sessions/performance/reads.js';
import { transcriptError } from './access.js';

const key = randomBytes(32);
type Query = z.infer<typeof transcriptPageQuerySchema>;
function payload(scope: TranscriptScope, query: Query, position: number) {
  const { sessionId, projectId, instanceId, generation } = scope;
  return {
    scope: { sessionId, projectId, instanceId, generation },
    runId: query.runId ?? null,
    view: query.view ?? 'timeline',
    position,
  };
}
export function signHistoryCursor(scope: TranscriptScope, query: Query, position: number) {
  const digest = createHmac('sha256', key)
    .update(JSON.stringify(payload(scope, query, position)))
    .digest('base64url');
  return position + '.' + digest;
}
export function parseHistoryCursor(cursor: string, scope: TranscriptScope, query: Query): number {
  const position = Number(cursor.split('.', 1)[0]);
  const value = readTranscriptHistoryPosition(payload(scope, query, position), scope, query);
  if (value !== undefined) {
    const expected = Buffer.from(signHistoryCursor(scope, query, value));
    const actual = Buffer.from(cursor);
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) return value;
  }
  throw transcriptError('SESSION_TRANSCRIPT_CURSOR_EXPIRED');
}
