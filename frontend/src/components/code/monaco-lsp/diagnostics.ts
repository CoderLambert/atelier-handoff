/**
 * @file 提供 Monaco LSP 诊断标记双向映射、QuickFix 直接发给 AI 修复与 CodeAction Provider。
 * @implementation 负责 LSP 诊断与 Monaco Marker 转换、仅 QuickFix 本地短路优化、工作区编辑与命令动作封装，并在存在诊断标记时按当前模型和版本注入「✨ 直接发给 AI 修复此错误」快捷动作。
 * @updated 2027-01-01T09:43:00+08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import type { LspDiagnostic } from '@shared/lsp';
import { getLspCodeActions } from '@/api/lsp';
import { uiI18n } from '@/i18n';
import { markerKey } from './handoff/selection';
import {
  ATELIER_LSP_MARKER_OWNER,
  modelContexts,
  partitionWorkspaceEditByOpenModels,
  type MarkerSeverityLike,
} from './state';

export const SEND_DIAGNOSTIC_TO_AI_COMMAND_ID = 'atelier.lsp.sendDiagnosticToAi';

export interface SendDiagnosticToAiPayload {
  readonly projectId: string;
  readonly filePath: string;
  readonly modelUri: string;
  readonly modelId: string;
  readonly documentVersion: number;
  readonly diagnostics?: readonly LspDiagnostic[];
  readonly line?: number;
  readonly column?: number;
}

function isAtelierLspMarkerOwner(owner?: string): boolean {
  if (!owner) return false;
  return owner === ATELIER_LSP_MARKER_OWNER || owner.startsWith(`${ATELIER_LSP_MARKER_OWNER}:`);
}

function readMarkerOwner(marker: Monaco.editor.IMarkerData): string | undefined {
  if ('owner' in marker && typeof marker.owner === 'string') {
    return marker.owner;
  }
  return undefined;
}

function isRangeOverlappingMarker(
  range: Pick<Monaco.IRange, 'startLineNumber' | 'startColumn' | 'endLineNumber' | 'endColumn'>,
  marker: Pick<
    Monaco.editor.IMarkerData,
    'startLineNumber' | 'startColumn' | 'endLineNumber' | 'endColumn'
  >,
): boolean {
  return !(
    marker.endLineNumber < range.startLineNumber ||
    marker.startLineNumber > range.endLineNumber ||
    (marker.endLineNumber === range.startLineNumber && marker.endColumn < range.startColumn) ||
    (marker.startLineNumber === range.endLineNumber && marker.startColumn > range.endColumn)
  );
}

function mapSingleMarkerToDiagnostic(
  monaco: MarkerSeverityLike,
  filePath: string,
  marker: Monaco.editor.IMarkerData,
): LspDiagnostic {
  let severity: LspDiagnostic['severity'] = 'info';
  if (marker.severity === monaco.MarkerSeverity.Error) severity = 'error';
  else if (marker.severity === monaco.MarkerSeverity.Warning) severity = 'warning';
  else if (marker.severity === monaco.MarkerSeverity.Hint) severity = 'hint';

  const rawCode =
    typeof marker.code === 'string'
      ? marker.code
      : marker.code && typeof marker.code === 'object' && 'value' in marker.code
        ? String(marker.code.value)
        : undefined;
  const owner = readMarkerOwner(marker);
  const source = marker.source || owner || undefined;

  return {
    path: filePath,
    line: Math.max(1, marker.startLineNumber),
    column: Math.max(1, marker.startColumn),
    endLine: Math.max(marker.startLineNumber, marker.endLineNumber),
    endColumn: Math.max(1, marker.endColumn),
    severity,
    message: marker.message,
    ...(source ? { source } : {}),
    ...(rawCode !== undefined ? { code: rawCode } : {}),
  };
}

export function collectOverlappingMarkerDiagnostics(
  monaco: PrunedMonaco,
  model: Monaco.editor.ITextModel,
  range: Pick<Monaco.IRange, 'startLineNumber' | 'startColumn' | 'endLineNumber' | 'endColumn'>,
  filePath: string,
  contextMarkers?: readonly Monaco.editor.IMarkerData[],
): LspDiagnostic[] {
  const sourceMarkers: readonly Monaco.editor.IMarkerData[] =
    contextMarkers && contextMarkers.length > 0
      ? contextMarkers
      : typeof monaco.editor.getModelMarkers === 'function'
        ? monaco.editor
            .getModelMarkers({ resource: model.uri })
            .filter((marker) => isRangeOverlappingMarker(range, marker))
        : [];
  if (sourceMarkers.length === 0) return [];

  const seen = new Set<string>();
  const result: LspDiagnostic[] = [];
  for (const marker of sourceMarkers) {
    const diag = mapSingleMarkerToDiagnostic(monaco, filePath, marker);
    const key = markerKey(diag);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(diag);
  }
  return result;
}

export function buildSendDiagnosticToAiCodeAction(
  payload: SendDiagnosticToAiPayload,
): Monaco.languages.CodeAction {
  const isZh = uiI18n.resolvedLanguage?.toLowerCase().startsWith('zh') ?? false;
  const title = isZh ? '✨ 直接发给 AI 修复此错误' : '✨ Send to AI to fix this issue';
  return {
    title,
    kind: 'quickfix',
    command: {
      id: SEND_DIAGNOSTIC_TO_AI_COMMAND_ID,
      title,
      arguments: [payload],
    },
  };
}

export function mapLspDiagnosticsToMarkers(
  monaco: MarkerSeverityLike,
  diagnostics: readonly LspDiagnostic[],
): Monaco.editor.IMarkerData[] {
  return diagnostics.map((item) => {
    let severity = monaco.MarkerSeverity.Info;
    if (item.severity === 'error') severity = monaco.MarkerSeverity.Error;
    else if (item.severity === 'warning') severity = monaco.MarkerSeverity.Warning;
    else if (item.severity === 'hint') severity = monaco.MarkerSeverity.Hint;

    const startLineNumber = Math.max(1, item.line);
    const startColumn = Math.max(1, item.column);
    const endLineNumber = Math.max(startLineNumber, item.endLine);
    const endColumn =
      endLineNumber === startLineNumber
        ? Math.max(startColumn + 1, item.endColumn)
        : Math.max(1, item.endColumn);

    return {
      severity,
      startLineNumber,
      startColumn,
      endLineNumber,
      endColumn,
      message: item.message,
      ...(item.source ? { source: item.source } : {}),
      ...(item.code !== undefined ? { code: String(item.code) } : {}),
    };
  });
}

export type MonacoMarkerInput = Pick<
  Monaco.editor.IMarker,
  | 'owner'
  | 'severity'
  | 'message'
  | 'source'
  | 'code'
  | 'startLineNumber'
  | 'startColumn'
  | 'endLineNumber'
  | 'endColumn'
>;

export function mapMonacoMarkersToLspDiagnostics(
  monaco: MarkerSeverityLike,
  filePath: string,
  markers: readonly MonacoMarkerInput[],
): LspDiagnostic[] {
  const results: LspDiagnostic[] = [];
  for (const marker of markers) {
    if (isAtelierLspMarkerOwner(marker.owner)) {
      continue;
    }
    let severity: LspDiagnostic['severity'] = 'info';
    if (marker.severity === monaco.MarkerSeverity.Error) severity = 'error';
    else if (marker.severity === monaco.MarkerSeverity.Warning) severity = 'warning';
    else if (marker.severity === monaco.MarkerSeverity.Hint) severity = 'hint';

    const rawCode =
      typeof marker.code === 'string'
        ? marker.code
        : marker.code && typeof marker.code === 'object' && 'value' in marker.code
          ? String(marker.code.value)
          : undefined;
    const source = marker.source || marker.owner || undefined;

    results.push({
      path: filePath,
      line: Math.max(1, marker.startLineNumber),
      column: Math.max(1, marker.startColumn),
      endLine: Math.max(marker.startLineNumber, marker.endLineNumber),
      endColumn: Math.max(1, marker.endColumn),
      severity,
      message: marker.message,
      ...(source ? { source } : {}),
      ...(rawCode !== undefined ? { code: rawCode } : {}),
    });
  }
  return results;
}

export function registerCodeActionProvider(monaco: PrunedMonaco, lang: string): void {
  if (typeof monaco.languages.registerCodeActionProvider === 'function') {
    {
      monaco.languages.registerCodeActionProvider(lang, {
        async provideCodeActions(model, range, context, token) {
          const ctx = modelContexts.get(model);
          if (!ctx) return { actions: [], dispose: () => {} };

          const overlappingDiagnostics = collectOverlappingMarkerDiagnostics(
            monaco,
            model,
            range,
            ctx.filePath,
            Array.isArray(context.markers) ? context.markers : undefined,
          );
          const aiFixAction =
            overlappingDiagnostics.length > 0
              ? buildSendDiagnosticToAiCodeAction({
                  projectId: ctx.projectId,
                  filePath: ctx.filePath,
                  modelUri: model.uri.toString(),
                  modelId: model.id,
                  documentVersion: model.getVersionId(),
                  diagnostics: overlappingDiagnostics,
                })
              : null;

          const onlyQuickFix =
            context.only === 'quickfix' || Boolean(context.only?.startsWith('quickfix.'));
          let shouldQueryBackend = true;
          if (onlyQuickFix) {
            const markers = Array.isArray(context.markers) ? context.markers : [];
            if (markers.length === 0) {
              return { actions: aiFixAction ? [aiFixAction] : [], dispose: () => {} };
            }
            const owners = markers.map((marker) => readMarkerOwner(marker));
            if (owners.some((owner) => owner !== undefined)) {
              if (!owners.some((owner) => isAtelierLspMarkerOwner(owner))) {
                shouldQueryBackend = false;
              }
            } else if (typeof monaco.editor.getModelMarkers === 'function') {
              const lspMarkers = monaco.editor
                .getModelMarkers({ resource: model.uri })
                .filter(
                  (marker) =>
                    isAtelierLspMarkerOwner(marker.owner) &&
                    isRangeOverlappingMarker(range, marker),
                );
              if (lspMarkers.length === 0) {
                shouldQueryBackend = false;
              }
            }
          }

          if (!shouldQueryBackend) {
            return { actions: aiFixAction ? [aiFixAction] : [], dispose: () => {} };
          }

          const ac = new AbortController();
          const cancelSub = token.onCancellationRequested(() => ac.abort());
          try {
            await ctx.flushSyncNow();
            if (token.isCancellationRequested || model.isDisposed()) {
              return { actions: [], dispose: () => {} };
            }
            const fetchCodeActions = ctx.getCodeActions ?? getLspCodeActions;
            const rawActions = await fetchCodeActions(
              ctx.projectId,
              {
                path: ctx.filePath,
                range: {
                  line: range.startLineNumber,
                  column: range.startColumn,
                  endLine: range.endLineNumber,
                  endColumn: range.endColumn,
                },
                ...(context.only ? { only: [context.only] } : {}),
              },
              ac.signal,
            );
            if (token.isCancellationRequested) return { actions: [], dispose: () => {} };
            const mapped: Monaco.languages.CodeAction[] = [];
            for (const act of rawActions) {
              if (act.edit) {
                const { openEdits, closedChanges } = partitionWorkspaceEditByOpenModels(
                  monaco,
                  ctx.projectId,
                  act.edit,
                );
                if (openEdits.length === 0 && closedChanges.length === 0) continue;
                mapped.push({
                  title: act.title,
                  ...(act.kind ? { kind: act.kind } : {}),
                  ...(act.isPreferred !== undefined ? { isPreferred: act.isPreferred } : {}),
                  ...(openEdits.length > 0 ? { edit: { edits: openEdits } } : {}),
                  ...(closedChanges.length > 0
                    ? {
                        command: {
                          id: 'atelier.lsp.applyClosedWorkspaceEdit',
                          title: act.title,
                          arguments: [
                            ctx.projectId,
                            closedChanges,
                            act.command
                              ? {
                                  projectId: ctx.projectId,
                                  filePath: ctx.filePath,
                                  serverId: act.serverId,
                                  command: act.command.command,
                                  arguments: act.command.arguments,
                                }
                              : undefined,
                          ],
                        },
                      }
                    : act.command
                      ? {
                          command: {
                            id: 'atelier.lsp.executeCodeActionCommand',
                            title: act.command.title || act.title,
                            arguments: [
                              {
                                projectId: ctx.projectId,
                                filePath: ctx.filePath,
                                serverId: act.serverId,
                                command: act.command.command,
                                arguments: act.command.arguments,
                              },
                            ],
                          },
                        }
                      : {}),
                });
              } else if (act.command) {
                mapped.push({
                  title: act.title,
                  ...(act.kind ? { kind: act.kind } : {}),
                  ...(act.isPreferred !== undefined ? { isPreferred: act.isPreferred } : {}),
                  command: {
                    id: 'atelier.lsp.executeCodeActionCommand',
                    title: act.command.title || act.title,
                    arguments: [
                      {
                        projectId: ctx.projectId,
                        filePath: ctx.filePath,
                        serverId: act.serverId,
                        command: act.command.command,
                        arguments: act.command.arguments,
                      },
                    ],
                  },
                });
              }
            }
            if (aiFixAction) {
              mapped.push(aiFixAction);
            }
            return { actions: mapped, dispose: () => {} };
          } catch {
            return { actions: aiFixAction ? [aiFixAction] : [], dispose: () => {} };
          } finally {
            cancelSub.dispose();
          }
        },
      });
    }
  }
}
