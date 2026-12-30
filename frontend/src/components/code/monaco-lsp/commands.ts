/**
 * @file 注册 Monaco LSP 全局命令执行器（跨文件编辑、发送诊断至 AI、CodeAction 命令）。
 * @implementation 封装 applyClosedWorkspaceEdit、SEND_DIAGNOSTIC_TO_AI_COMMAND_ID 与 executeCodeActionCommand 三个全局命令注册。
 * @updated 2026-12-29T02:58:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import { buildAtelierModelUri } from '../monaco-uri';
import type { LspWorkspaceFileEdit } from '@shared/lsp';
import { applyLspWorkspaceEdit, executeLspCommand } from '@/api/lsp';
import { workbenchPluginBridge } from '@/app/plugins';
import { uiI18n } from '@/i18n';
import { hostToastStore } from '@components/ui/toast-store';
import { buildDiagnosticAiFixPrompt } from './ai-fix-prompt';
import {
  collectOverlappingMarkerDiagnostics,
  SEND_DIAGNOSTIC_TO_AI_COMMAND_ID,
  type SendDiagnosticToAiPayload,
} from './diagnostics';

export function registerMonacoLspCommands(monaco: PrunedMonaco): void {
  const runCodeActionCommandPayload = async (payload: unknown): Promise<void> => {
    if (!payload || typeof payload !== 'object') return;
    const req = payload as {
      readonly projectId?: string;
      readonly filePath?: string;
      readonly serverId?: string;
      readonly command?: string;
      readonly arguments?: unknown[];
    };
    if (!req.projectId || !req.filePath || !req.command) return;
    const res = await executeLspCommand(req.projectId, {
      path: req.filePath,
      ...(req.serverId ? { serverId: req.serverId } : {}),
      command: req.command,
      ...(Array.isArray(req.arguments) ? { arguments: req.arguments } : {}),
    });
    if (!res.edit || res.edit.changes.length === 0) return;

    const openModels =
      typeof monaco.editor.getModels === 'function' ? monaco.editor.getModels() : [];
    const modelByUri = new Map(openModels.map((m) => [m.uri.toString(), m]));
    const openChanges: Array<{ model: Monaco.editor.ITextModel; fileEdit: LspWorkspaceFileEdit }> =
      [];
    const closedChanges: LspWorkspaceFileEdit[] = [];

    for (const fileEdit of res.edit.changes) {
      const uriStr = buildAtelierModelUri(monaco, req.projectId, fileEdit.path).toString();
      const targetModel = modelByUri.get(uriStr);
      if (targetModel && !targetModel.isDisposed()) {
        openChanges.push({ model: targetModel, fileEdit });
      } else {
        closedChanges.push(fileEdit);
      }
    }

    if (closedChanges.length > 0) {
      await applyLspWorkspaceEdit(req.projectId, { changes: closedChanges });
    }
    for (const { model: targetModel, fileEdit } of openChanges) {
      if (targetModel.isDisposed()) continue;
      targetModel.pushStackElement();
      targetModel.pushEditOperations(
        [],
        fileEdit.edits.map((te) => ({
          range: {
            startLineNumber: te.range.line,
            startColumn: te.range.column,
            endLineNumber: te.range.endLine,
            endColumn: te.range.endColumn,
          },
          text: te.newText,
        })),
        () => null,
      );
      targetModel.pushStackElement();
    }
  };

  if (typeof monaco.editor.registerCommand !== 'function') return;

  monaco.editor.registerCommand(
    'atelier.lsp.applyClosedWorkspaceEdit',
    (_accessor, projectIdArg: unknown, closedChangesArg: unknown, followUpCommandArg?: unknown) => {
      if (typeof projectIdArg !== 'string' || !Array.isArray(closedChangesArg)) return;
      void (async () => {
        try {
          await applyLspWorkspaceEdit(projectIdArg, {
            changes: closedChangesArg as LspWorkspaceFileEdit[],
          });
          if (followUpCommandArg) {
            await runCodeActionCommandPayload(followUpCommandArg);
          }
        } catch (error) {
          console.warn('[LSP] Failed to apply closed workspace edit:', error);
        }
      })();
    },
  );

  monaco.editor.registerCommand(
    SEND_DIAGNOSTIC_TO_AI_COMMAND_ID,
    (_accessor, payloadArg: unknown) => {
      void (async () => {
        if (!payloadArg || typeof payloadArg !== 'object') return;
        const payload = payloadArg as Partial<SendDiagnosticToAiPayload>;
        if (!payload.filePath) return;
        const openModels =
          typeof monaco.editor.getModels === 'function' ? monaco.editor.getModels() : [];
        const targetModel = payload.modelUri
          ? openModels.find((m) => !m.isDisposed() && m.uri.toString() === payload.modelUri)
          : undefined;
        let diagnostics =
          Array.isArray(payload.diagnostics) && payload.diagnostics.length > 0
            ? payload.diagnostics
            : [];
        if (
          diagnostics.length === 0 &&
          targetModel &&
          !targetModel.isDisposed() &&
          typeof payload.line === 'number' &&
          typeof payload.column === 'number'
        ) {
          diagnostics = collectOverlappingMarkerDiagnostics(
            monaco,
            targetModel,
            {
              startLineNumber: payload.line,
              startColumn: payload.column,
              endLineNumber: payload.line,
              endColumn: payload.column,
            },
            payload.filePath,
          );
        }
        if (diagnostics.length === 0) return;
        const fileContentByPath = new Map<string, string>();
        if (targetModel && !targetModel.isDisposed()) {
          fileContentByPath.set(payload.filePath, targetModel.getValue());
        }
        const isZh = uiI18n.resolvedLanguage?.toLowerCase().startsWith('zh') ?? false;
        const prompt = buildDiagnosticAiFixPrompt({
          diagnostics,
          fileContentByPath,
          locale: isZh ? 'zh' : 'en',
        });
        if (!prompt.trim()) return;
        const result = await workbenchPluginBridge.insertToComposer({
          text: prompt,
          contextPaths: [payload.filePath],
          mode: 'replace',
          focus: true,
          submit: true,
        });
        if (!result.ok) {
          hostToastStore.show({
            message:
              result.message ||
              (isZh ? '发送给 AI 失败，请确认已打开会话。' : 'Failed to send diagnostic to AI.'),
            tone: 'warning',
          });
        }
      })();
    },
  );

  monaco.editor.registerCommand(
    'atelier.lsp.executeCodeActionCommand',
    (_accessor, payload: unknown) => {
      void (async () => {
        try {
          await runCodeActionCommandPayload(payload);
        } catch (error) {
          console.warn('[LSP] Failed to execute code action command:', error);
        }
      })();
    },
  );
}
