/**
 * @file Monaco 扩展与桥接单测共享的假 Monaco/Model/Editor 夹具与快照构造器。
 * @implementation 提供轻量内存态 Monaco Stub、文本模型与编辑器替身及扩展启用快照，供 monaco-extensions 子单测复用。
 * @updated 2027-01-02T00:22:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  type EditorExtensionsSnapshot,
} from '@shared/editor-extensions';

interface RegisteredCompletionProvider {
  readonly language: string;
  readonly provider: Monaco.languages.CompletionItemProvider;
  disposed: boolean;
}

function asStub<T>(value: unknown): T {
  return value as T;
}

export function createFakeMonacoHarness() {
  const completionProviders: RegisteredCompletionProvider[] = [];
  const monacoStub = {
    MarkerSeverity: { Hint: 1, Info: 2, Warning: 4, Error: 8 },
    languages: {
      CompletionItemKind: {
        Method: 0,
        Function: 1,
        Constructor: 2,
        Field: 3,
        Variable: 4,
        Class: 5,
        Struct: 6,
        Interface: 7,
        Module: 8,
        Property: 9,
        Event: 10,
        Operator: 11,
        Unit: 12,
        Value: 13,
        Constant: 14,
        Enum: 15,
        EnumMember: 16,
        Keyword: 17,
        Text: 18,
        Color: 19,
        File: 20,
        Reference: 21,
        Folder: 23,
        TypeParameter: 24,
        Snippet: 27,
      },
      CompletionItemInsertTextRule: {
        InsertAsSnippet: 4,
      },
      registerDefinitionProvider: () => ({ dispose() {} }),
      registerReferenceProvider: () => ({ dispose() {} }),
      registerDocumentSymbolProvider: () => ({ dispose() {} }),
      registerHoverProvider: () => ({ dispose() {} }),
      registerSignatureHelpProvider: () => ({ dispose() {} }),
      registerCompletionItemProvider: (
        language: string,
        provider: Monaco.languages.CompletionItemProvider,
      ) => {
        const record: RegisteredCompletionProvider = { language, provider, disposed: false };
        completionProviders.push(record);
        return {
          dispose() {
            record.disposed = true;
          },
        };
      },
    },
    editor: {
      registerEditorOpener: () => ({ dispose() {} }),
      setModelMarkers: () => {},
    },
    Uri: {
      parse: (v: string) => ({ toString: () => v }),
    },
  };

  return {
    monaco: asStub<typeof Monaco>(monacoStub),
    completionProviders,
  };
}

export function createFakeModel(initialContent: string, languageId = 'typescript') {
  let content = initialContent;
  let disposed = false;
  const modelStub = {
    getValue: () => content,
    setValue: (next: string) => {
      content = next;
    },
    getLanguageId: () => languageId,
    isDisposed: () => disposed,
    getValueInRange: (range: Monaco.IRange) => {
      const lines = content.split('\n');
      const line = lines[range.startLineNumber - 1] ?? '';
      return line.slice(Math.max(0, range.startColumn - 1), Math.max(0, range.endColumn - 1));
    },
    getLineContent: (lineNumber: number) => content.split('\n')[lineNumber - 1] ?? '',
    uri: { toString: () => 'atelier://proj-1/src/App.tsx', path: '/src/App.tsx' },
  };
  return {
    model: asStub<Monaco.editor.ITextModel>(modelStub),
    setContent: (next: string) => {
      content = next;
    },
    markDisposed: () => {
      disposed = true;
    },
  };
}

export function createFakeEditor(model: Monaco.editor.ITextModel) {
  let contentListeners = 0;
  let disposedListeners = 0;
  const editorStub = {
    getModel: () => model,
    getPosition: () => ({ lineNumber: 1, column: 1 }),
    onDidChangeModelContent: () => {
      contentListeners += 1;
      return {
        dispose() {
          disposedListeners += 1;
        },
      };
    },
    executeEdits: () => true,
    setPosition: () => {},
  };
  return {
    editor: asStub<Monaco.editor.IStandaloneCodeEditor>(editorStub),
    getCounts: () => ({ contentListeners, disposedListeners }),
  };
}

export function buildSnapshot(
  enabledMap: Readonly<Record<string, boolean>>,
  settingsMap: Readonly<Record<string, Record<string, unknown>>> = {},
): EditorExtensionsSnapshot {
  return {
    projectId: 'proj-1',
    updatedAt: new Date().toISOString(),
    items: BUILTIN_EDITOR_EXTENSIONS.map((manifest) => ({
      manifest,
      installState: 'installed',
      globalEnabled: enabledMap[manifest.id] ?? manifest.defaultEnabled,
      projectOverride: null,
      effectiveEnabled: enabledMap[manifest.id] ?? manifest.defaultEnabled,
      effectiveSettings: settingsMap[manifest.id] ?? {},
      recommended: false,
      runtimeState: manifest.kind === 'lsp-server' ? 'idle' : undefined,
    })),
  };
}
