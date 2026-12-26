/**
 * @file 提供 Monaco LSP 诊断标记双向映射与 CodeAction / QuickFix Provider。
 * @implementation 负责 LSP 诊断与 Monaco Marker 转换、仅 QuickFix 本地短路优化以及工作区编辑与命令动作封装。
 * @updated 2026-12-26T03:22:00-06:00
 */
import type * as Monaco from 'monaco-editor';
import type { LspDiagnostic } from '@shared/lsp';
import { getLspCodeActions } from '@/api/lsp';
import {
  ATELIER_LSP_MARKER_OWNER,
  modelContexts,
  partitionWorkspaceEditByOpenModels,
  type MarkerSeverityLike,
} from './state';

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

export function registerCodeActionProvider(monaco: typeof Monaco, lang: string): void {
  if (typeof monaco.languages.registerCodeActionProvider === 'function') {
    {
      monaco.languages.registerCodeActionProvider(lang, {
        async provideCodeActions(model, range, context, token) {
          const ctx = modelContexts.get(model);
          if (!ctx) return { actions: [], dispose: () => {} };
          const onlyQuickFix =
            context.only === 'quickfix' || Boolean(context.only?.startsWith('quickfix.'));
          if (onlyQuickFix) {
            const markers = Array.isArray(context.markers) ? context.markers : [];
            if (markers.length === 0) {
              return { actions: [], dispose: () => {} };
            }
            const owners = markers.map((marker) => readMarkerOwner(marker));
            if (owners.some((owner) => owner !== undefined)) {
              if (!owners.some((owner) => isAtelierLspMarkerOwner(owner))) {
                return { actions: [], dispose: () => {} };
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
                return { actions: [], dispose: () => {} };
              }
            }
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
            return { actions: mapped, dispose: () => {} };
          } catch {
            return { actions: [], dispose: () => {} };
          } finally {
            cancelSub.dispose();
          }
        },
      });
    }
  }
}
