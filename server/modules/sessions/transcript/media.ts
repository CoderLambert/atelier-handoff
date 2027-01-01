/**
 * @file 按需读取会话工具的 Read 图片与留存 Bash 日志。
 * @implementation 复用已验证的二进制读取，文件 I/O 后重新校验授权、代次与工具修订。
 * @updated 2027-01-01T13:00:00+08:00
 */
import type { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import type { transcriptToolMediaQuerySchema } from '#shared/sessions/performance/reads.js';
import { isReadImageOutput } from '#shared/tools/tool-output-image.js';
import { decodeToolOutputImage } from '#server/infra/attachments/tool-output-image.js';
import type { Store } from '#server/store.js';
import {
  authorizeReceiptScope,
  requireTranscriptTool,
  transcriptContentChanged,
  transcriptReceiptRevision,
  transcriptTargetUnavailable,
} from './receipts-access.js';
import { readTranscriptOutput, type TranscriptReceiptFiles } from './receipts-output.js';
import { hasSavedTranscriptBashLog } from './receipts-projection.js';

export async function readTranscriptMedia(
  store: Store,
  scope: TranscriptScope,
  toolCallId: string,
  query: z.infer<typeof transcriptToolMediaQuerySchema>,
  files: TranscriptReceiptFiles,
  signal?: AbortSignal,
): Promise<{ bytes: Buffer; type: string }> {
  signal?.throwIfAborted();
  const load = () =>
    store.readTransaction(() => {
      authorizeReceiptScope(store, scope, query);
      const tool = requireTranscriptTool(store, scope, toolCallId);
      if (transcriptReceiptRevision(store, scope, 'tool', toolCallId) !== query.revision)
        throw transcriptContentChanged();
      if (query.view === 'image' ? !isReadImageOutput(tool) : !hasSavedTranscriptBashLog(tool))
        throw transcriptTargetUnavailable();
      return tool;
    });

  const tool = load();
  const output = await readTranscriptOutput(files, tool, query.view === 'bash-log', load, signal);
  if (query.view === 'bash-log')
    return { bytes: Buffer.from(output, 'utf8'), type: 'text/plain; charset=utf-8' };

  try {
    return decodeToolOutputImage(output);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) throw transcriptTargetUnavailable();
    throw error;
  }
}
