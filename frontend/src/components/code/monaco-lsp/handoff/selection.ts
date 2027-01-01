/**
 * @file 识别诊断所属模型、来源及完整范围。
 * @implementation 模型标识和单调版本共同防止重开文件或撤销编辑时误用旧命令。
 * @updated 2027-01-01T03:20:00+08:00
 */
import type * as Monaco from 'monaco-editor';
import type { LspDiagnostic } from '@shared/lsp';

export function isCurrentModel(
  model: Pick<Monaco.editor.ITextModel, 'id' | 'getVersionId' | 'isDisposed'>,
  expected: { modelId: string; documentVersion: number },
) {
  return (
    !model.isDisposed() &&
    model.id === expected.modelId &&
    model.getVersionId() === expected.documentVersion
  );
}

export function markerOrigin(owner: string) {
  return owner === 'atelier-lsp' || owner.startsWith('atelier-lsp:') ? 'lsp' : 'marker';
}

export function markerKey(d: LspDiagnostic) {
  return JSON.stringify([
    d.path,
    d.line,
    d.column,
    d.endLine,
    d.endColumn,
    d.severity,
    d.source,
    d.code,
    d.message,
  ]);
}
