/**
 * @file 按授权范围读取大正文与工具回执的有界内容页。
 * @implementation 验证来源和修订，按完整 JSON 的 UTF-8 字节预算裁剪 UTF-16 区间。
 * @updated 2027-01-01T13:00:00+08:00
 */
import type { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { transcriptJsonBytes, transcriptLimits } from '#shared/sessions/performance/bounds.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import type {
  transcriptContentQuerySchema,
  TranscriptContentPage,
} from '#shared/sessions/performance/reads.js';
import { isReadImageOutput } from '#shared/tools/tool-output-image.js';
import type { Store } from '#server/store.js';
import { parseTranscriptTextSource, splitsSurrogatePair } from './content-projection.js';
import { readTranscriptProjectedText } from './content-source.js';
import {
  authorizeReceiptScope,
  findTranscriptRecord,
  requireTranscriptTool,
  requireTranscriptToolPermission,
  transcriptContentChanged,
  transcriptReceiptRevision,
  transcriptTargetUnavailable,
} from './receipts-access.js';
import {
  permissionEvidence,
  readTranscriptOutput,
  type TranscriptReceiptFiles,
} from './receipts-output.js';

function contentPage(
  scope: TranscriptScope,
  contentId: string,
  revision: number,
  offset: number,
  text: string,
): TranscriptContentPage {
  if (offset > text.length || splitsSurrogatePair(text, offset))
    throw new AppError('INVALID_INPUT', '此位置不在有效的正文边界。', 400);

  const page = (end: number): TranscriptContentPage => ({
    version: 1,
    scope,
    contentId,
    revision,
    offset,
    utf16Length: text.length,
    text: text.slice(offset, end),
    nextOffset: end < text.length ? end : null,
  });
  let low = offset;
  let high = Math.min(text.length, offset + transcriptLimits.contentBytes);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const end = middle - Number(splitsSurrogatePair(text, middle));
    if (transcriptJsonBytes(page(end)) <= transcriptLimits.contentBytes) low = middle;
    else high = middle - 1;
  }
  return page(low - Number(splitsSurrogatePair(text, low)));
}

export async function readTranscriptContent(
  store: Store,
  scope: TranscriptScope,
  contentId: string,
  query: z.infer<typeof transcriptContentQuerySchema>,
  files: TranscriptReceiptFiles,
  signal?: AbortSignal,
): Promise<TranscriptContentPage> {
  signal?.throwIfAborted();
  const { offset = 0, revision } = query;
  const load = () =>
    store.readTransaction(() => {
      authorizeReceiptScope(store, scope, query);
      const source = parseTranscriptTextSource(contentId);
      if (!source) throw transcriptTargetUnavailable();
      if (source.kind === 'permission') {
        const permission = findTranscriptRecord(store, 'permissions', source.id);
        if (!permission || permission.sessionId !== scope.sessionId)
          throw transcriptTargetUnavailable();
        const tool = requireTranscriptTool(store, scope, permission.toolCallId);
        requireTranscriptToolPermission(store, tool, source.id);
        if (transcriptReceiptRevision(store, scope, 'permission', source.id) !== revision)
          throw transcriptContentChanged();
        const text = permissionEvidence(permission, source.field);
        if (text === undefined) throw transcriptTargetUnavailable();
        return { text };
      }

      if (source.kind === 'tool') {
        const tool = requireTranscriptTool(store, scope, source.id);
        if (transcriptReceiptRevision(store, scope, 'tool', source.id) !== revision)
          throw transcriptContentChanged();
        if (source.field === 'input') return { text: tool.inputSummary };
        if (source.field === 'command' && tool.command !== undefined) return { text: tool.command };
        if (source.field !== 'output' || isReadImageOutput(tool))
          throw transcriptTargetUnavailable();
        if (tool.outputTruncated) return { tool };
        return { text: tool.output };
      }

      return { text: readTranscriptProjectedText(store, scope, source, contentId, revision) };
    });

  const target = load();
  let text: string;
  if (target.tool) {
    text = await readTranscriptOutput(files, target.tool, false, load, signal);
    const { outputLength } = target.tool;
    if (outputLength !== undefined && outputLength !== text.length)
      throw transcriptContentChanged();
  } else {
    text = target.text;
  }
  return contentPage(scope, contentId, revision, offset, text);
}
