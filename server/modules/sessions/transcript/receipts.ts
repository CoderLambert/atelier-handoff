/**
 * @file 提供工具详情索引与现行审批的关联核验。
 * @implementation 只暴露授权字段及分页引用，已知长度的归档在内容请求前无需读盘。
 * @updated 2027-01-01T14:00:00+08:00
 */
import type { z } from 'zod';
import type { Permission } from '#shared/run/types.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import {
  transcriptToolDetailSchema,
  type transcriptToolDetailQuerySchema,
  type TranscriptToolDetail,
} from '#shared/sessions/performance/reads.js';
import { isReadImageOutput } from '#shared/tools/tool-output-image.js';
import type { Store } from '#server/store.js';
import {
  projectTranscriptReference,
  projectTranscriptText,
  type TranscriptPermissionTextField,
  type TranscriptTextSource,
} from './content-projection.js';
import {
  authorizeReceiptScope,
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

const evidenceFields = [
  'permission-before',
  'permission-after',
  'permission-diff',
  'permission-reason',
] as const;

export function requireTranscriptPermission(
  store: Store,
  scope: TranscriptScope,
  toolCallId: string,
  permissionId: string,
): Permission {
  return store.readTransaction(() => {
    authorizeReceiptScope(store, scope);
    const tool = requireTranscriptTool(store, scope, toolCallId);
    if (tool.permissionId !== permissionId) throw transcriptTargetUnavailable();
    return requireTranscriptToolPermission(store, tool, permissionId);
  });
}

export async function readTranscriptToolDetail(
  store: Store,
  scope: TranscriptScope,
  toolCallId: string,
  query: z.infer<typeof transcriptToolDetailQuerySchema>,
  files: TranscriptReceiptFiles,
  signal?: AbortSignal,
): Promise<TranscriptToolDetail> {
  signal?.throwIfAborted();
  const load = () =>
    store.readTransaction(() => {
      authorizeReceiptScope(store, scope);
      const tool = requireTranscriptTool(store, scope, toolCallId);
      const revision = transcriptReceiptRevision(store, scope, 'tool', toolCallId);
      const permission =
        query.permissionId === undefined
          ? undefined
          : requireTranscriptToolPermission(store, tool, query.permissionId);
      return {
        tool,
        revision,
        permission,
        permissionRevision: permission
          ? transcriptReceiptRevision(store, scope, 'permission', permission.id)
          : revision,
      };
    });

  const { tool, revision, permission, permissionRevision } = load();
  const sections: TranscriptToolDetail['sections'] = [];
  const add = (
    kind: TranscriptToolDetail['sections'][number]['kind'],
    text: string | undefined,
    source: TranscriptTextSource,
    sourceRevision: number,
  ) => {
    if (text !== undefined)
      sections.push({ kind, content: projectTranscriptText(text, source, sourceRevision, 768) });
  };
  const addEvidence = (field: TranscriptPermissionTextField) => {
    if (!permission) return;
    add(
      field,
      permissionEvidence(permission, field),
      { kind: 'permission', id: permission.id, field },
      permissionRevision,
    );
  };

  if (tool.inputSummary)
    add('input', tool.inputSummary, { kind: 'tool', id: tool.id, field: 'input' }, revision);
  if (permission?.command != null) addEvidence('command');
  else if (tool.command !== undefined)
    add('command', tool.command, { kind: 'tool', id: tool.id, field: 'command' }, revision);

  if (tool.output && !isReadImageOutput(tool)) {
    const source = { kind: 'tool', id: tool.id, field: 'output' } as const;
    if (!tool.outputTruncated) add('output', tool.output, source, revision);
    else if (
      typeof tool.outputLength === 'number' &&
      Number.isSafeInteger(tool.outputLength) &&
      tool.outputLength > 0
    ) {
      sections.push({
        kind: 'output',
        content: projectTranscriptReference(source, revision, tool.output, tool.outputLength),
      });
    } else {
      const output = await readTranscriptOutput(
        files,
        tool,
        false,
        () => {
          const latest = load();
          if (latest.revision !== revision || latest.permissionRevision !== permissionRevision)
            throw transcriptContentChanged();
        },
        signal,
      );
      add('output', output, source, revision);
    }
  }
  for (const field of evidenceFields) addEvidence(field);
  signal?.throwIfAborted();
  return transcriptToolDetailSchema.parse({
    version: 1,
    scope,
    toolCallId,
    revision,
    sections,
    ...(permission
      ? {
          permission: {
            id: permission.id,
            decisionVersion: permission.version,
            path: permission.path && permission.path.length <= 1024 ? permission.path : undefined,
          },
        }
      : {}),
  });
}
