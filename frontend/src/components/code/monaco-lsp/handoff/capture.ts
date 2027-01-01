/**
 * @file 从当前 Monaco 模型捕获单条或重叠诊断并固定原始会话。
 * @implementation 对照模型注册表与实时 marker，保留可撤销监听，仅在本机对全文取摘要，不将全文传给会话。
 * @updated 2027-01-01T03:20:00+08:00
 */
import { z } from 'zod';
import type { PrunedMonaco } from '@components/code/monaco/monaco-runtime';
import { workbenchPluginBridge } from '@/app/plugins/host-sdk/workbench-bridge-registry';
import { selectedDiagnostic } from '@shared/sessions/interop/diagnostic-handoff';
import { modelContexts } from '../state';
import { collectOverlappingMarkerDiagnostics } from '../diagnostics';
import { isCurrentModel, markerOrigin, markerKey } from './selection';
import {
  openDiagnostic,
  type DiagnosticPreview,
} from '@/app/plugins/host-sdk/diagnostic-handoff/store';

const payloadSchema = z.strictObject({
  projectId: z.string().min(1),
  filePath: z.string().min(1),
  modelUri: z.string().min(1),
  modelId: z.string().min(1),
  documentVersion: z.int().positive(),
  diagnostics: z.array(selectedDiagnostic).min(1).optional(),
  line: z.int().positive().optional(),
  column: z.int().positive().optional(),
});

async function editorVersion(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('');
}

export function captureDiagnostic(monaco: PrunedMonaco, raw: unknown) {
  const parsed = payloadSchema.safeParse(raw);
  if (!parsed.success) return false;
  const expected = parsed.data;
  const { projectId, filePath, modelUri, line, column, documentVersion } = expected;
  const model = monaco.editor
    .getModels()
    .find((m) => !m.isDisposed() && m.uri.toString() === modelUri);
  const ctx = model && modelContexts.get(model);
  if (
    !model ||
    !ctx ||
    ctx.projectId !== projectId ||
    ctx.filePath !== filePath ||
    !isCurrentModel(model, expected)
  )
    return false;
  const active = workbenchPluginBridge.getActiveContext();
  const requested = new Set(expected.diagnostics?.map(markerKey));
  const read = (): DiagnosticPreview['markers'] => {
    if (!isCurrentModel(model, expected) || modelContexts.get(model) !== ctx) return [];
    return monaco.editor.getModelMarkers({ resource: model.uri }).flatMap((marker) => {
      if (
        !expected.diagnostics &&
        (!line || !column || !monaco.Range.containsPosition(marker, { lineNumber: line, column }))
      )
        return [];
      const [d] = collectOverlappingMarkerDiagnostics(monaco, model, marker, filePath, [marker]);
      if (
        !d ||
        (expected.diagnostics && !requested.has(markerKey(d))) ||
        d.line > model.getLineCount()
      )
        return [];
      const checked = selectedDiagnostic.safeParse(d);
      if (!checked.success) return [];
      const text = model.getLineContent(d.line);
      const from = Math.max(0, d.column - 1 - 1200);
      return [
        {
          diagnostic: checked.data,
          origin: markerOrigin(marker.owner),
          snippet: text.slice(from, from + 2400),
        },
      ];
    });
  };
  const markers = read();
  if (!markers.length) return false;
  openDiagnostic({
    eventId: crypto.randomUUID(),
    projectId,
    filePath,
    documentVersion,
    markers,
    sessionId: active.projectId === projectId ? (active.sessionId ?? undefined) : undefined,
    hash: editorVersion(model.getValue(undefined, true)),
    current(choice) {
      return read().some(
        (item) =>
          item.origin === choice.origin &&
          markerKey(item.diagnostic) === markerKey(choice.diagnostic),
      );
    },
    subscribe(listener) {
      const handles = [
        model.onDidChangeContent(listener),
        model.onWillDispose(listener),
        monaco.editor.onDidChangeMarkers((resources) => {
          if (resources.some((resource) => resource.toString() === modelUri)) listener();
        }),
      ];
      return () => handles.forEach((h) => h.dispose());
    },
    focus() {
      const editor = monaco.editor.getEditors().find((e) => e.getModel() === model);
      editor?.focus();
    },
  });
  return true;
}
