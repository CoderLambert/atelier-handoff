/**
 * @file 构造标准 LSP 客户端能力声明（ClientCapabilities）。
 * @implementation 从 client/protocol-helpers.ts 拆出，集中声明文档同步、补全、悬停、诊断、重命名与代码操作等客户端协议能力。
 * @updated 2026-12-28T13:54:00-08:00
 */
import type { ClientCapabilities } from 'vscode-languageserver-protocol';

export function buildClientCapabilities(): ClientCapabilities {
  return {
    workspace: {
      applyEdit: true,
      workspaceEdit: {
        documentChanges: true,
        resourceOperations: ['create'],
      },
      executeCommand: { dynamicRegistration: false },
      configuration: true,
      workspaceFolders: true,
      didChangeWatchedFiles: {
        dynamicRegistration: true,
        relativePatternSupport: true,
      },
      diagnostics: {
        refreshSupport: true,
      },
    },
    textDocument: {
      synchronization: {
        didSave: true,
        dynamicRegistration: false,
      },
      publishDiagnostics: {
        relatedInformation: false,
      },
      diagnostic: {
        dynamicRegistration: false,
      },
      definition: {
        linkSupport: true,
      },
      typeDefinition: {
        dynamicRegistration: true,
        linkSupport: true,
      },
      implementation: {
        dynamicRegistration: true,
        linkSupport: true,
      },
      references: {},
      documentHighlight: {
        dynamicRegistration: true,
      },
      hover: {
        dynamicRegistration: true,
        contentFormat: ['markdown', 'plaintext'],
      },
      documentSymbol: {
        hierarchicalDocumentSymbolSupport: true,
      },
      colorProvider: {
        dynamicRegistration: true,
      },
      completion: {
        dynamicRegistration: true,
        contextSupport: true,
        completionItem: {
          snippetSupport: true,
          documentationFormat: ['markdown', 'plaintext'],
          resolveSupport: {
            properties: ['documentation', 'detail', 'additionalTextEdits'],
          },
        },
      },
      signatureHelp: {
        contextSupport: true,
        signatureInformation: {
          documentationFormat: ['markdown', 'plaintext'],
          parameterInformation: {
            labelOffsetSupport: true,
          },
        },
      },
      codeAction: {
        codeActionLiteralSupport: {
          codeActionKind: {
            valueSet: [
              'quickfix',
              'refactor',
              'refactor.extract',
              'refactor.inline',
              'refactor.rewrite',
              'source',
              'source.organizeImports',
              'source.organizeImports.ts',
              'source.removeUnusedImports.ts',
              'source.sortImports.ts',
              'source.fixAll',
              'source.fixAll.ts',
              'source.fixAll.oxc',
            ],
          },
        },
        isPreferredSupport: true,
        dataSupport: true,
        resolveSupport: {
          properties: ['edit'],
        },
      },
      formatting: {},
      rename: {
        prepareSupport: true,
      },
    },
  };
}
