/**
 * @file 为 supportsSurround=true 的代码片段注册 Monaco Surround With（refactor.surround）代码动作。
 * @implementation 仅在存在非空选区时展示可用包裹模板，执行时委托裁剪版 Monaco 内置 snippetController2.insert() 原生消费 $TM_SELECTED_TEXT 并保留撤销栈。
 * @updated 2026-12-30T14:45:00+08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PluginSnippetItem } from '@shared/editor-extensions';

interface SnippetControllerLike {
  insert?: (template: string) => void;
}

export interface SurroundSnippetEntry {
  readonly id: string;
  readonly label: string;
  readonly insertText: string;
  readonly snippet: PluginSnippetItem;
}

export function insertSnippetViaController(
  editor: Monaco.editor.ICodeEditor | null | undefined,
  insertText: string,
): boolean {
  if (!editor || typeof editor.getContribution !== 'function') return false;
  const controller = editor.getContribution('snippetController2') as SnippetControllerLike | null;
  if (!controller || typeof controller.insert !== 'function') return false;
  controller.insert(insertText);
  return true;
}

export function registerSnippetSurroundCodeActions(
  monaco: Pick<typeof Monaco, 'languages' | 'editor'>,
  scopeKey: string,
  language: string,
  entries: readonly SurroundSnippetEntry[],
  resolveEditor?: () => Monaco.editor.ICodeEditor | null,
): Monaco.IDisposable {
  if (entries.length === 0 || typeof monaco.languages?.registerCodeActionProvider !== 'function') {
    return { dispose() {} };
  }

  const safeScope = scopeKey.replace(/[^a-zA-Z0-9._-]/g, '_');
  const commandId = `atelier.snippet.surround.${safeScope}.${language}`;
  const disposables: Monaco.IDisposable[] = [];

  if (typeof monaco.editor?.registerCommand === 'function') {
    disposables.push(
      monaco.editor.registerCommand(commandId, (_accessor, insertText: unknown) => {
        if (typeof insertText !== 'string' || !insertText) return;
        const editor = resolveEditor?.() ?? null;
        insertSnippetViaController(editor, insertText);
      }),
    );
  }

  disposables.push(
    monaco.languages.registerCodeActionProvider(
      language,
      {
        provideCodeActions(_model, range) {
          const isEmpty =
            range.startLineNumber === range.endLineNumber && range.startColumn === range.endColumn;
          if (isEmpty) return { actions: [], dispose() {} };

          const actions: Monaco.languages.CodeAction[] = entries.map((entry) => ({
            title: `Surround with: ${entry.label}`,
            kind: 'refactor.surround',
            command: {
              id: commandId,
              title: `Surround with: ${entry.label}`,
              arguments: [entry.insertText],
            },
          }));
          return { actions, dispose() {} };
        },
      },
      { providedCodeActionKinds: ['refactor.surround'] },
    ),
  );

  return {
    dispose() {
      for (const d of disposables) {
        try {
          d.dispose();
        } catch {
          // Isolate disposal errors.
        }
      }
    },
  };
}
