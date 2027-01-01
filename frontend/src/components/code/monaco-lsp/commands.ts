/**
 * @file 注册 Monaco LSP 全局命令执行器（跨文件编辑、发送诊断至 AI、CodeAction 命令）。
 * @implementation 诊断命令只打开绑定模型和目标的确认预览。封装 applyClosedWorkspaceEdit、SEND_DIAGNOSTIC_TO_AI_COMMAND_ID 与 executeCodeActionCommand 三个全局命令注册。
 * @updated 2027-01-01T03:20:00+08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import { buildAtelierModelUri } from '../monaco-uri';
import type { LspWorkspaceFileEdit } from '@shared/lsp';
import { applyLspWorkspaceEdit, executeLspCommand } from '@/api/lsp';
import { getTranslator } from '@/i18n';
import { hostToastStore } from '@components/ui/toast-store';
import { captureDiagnostic } from './handoff/capture';
import { SEND_DIAGNOSTIC_TO_AI_COMMAND_ID } from './diagnostics';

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
      if (!captureDiagnostic(monaco, payloadArg)) {
        hostToastStore.show({
          tone: 'warning',
          message: getTranslator('diagnosticHandoff')('stale'),
        });
      }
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
