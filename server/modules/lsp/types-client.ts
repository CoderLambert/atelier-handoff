/**
 * @file 定义单个 LSP 后端客户端（LspBackendClient）与能力枚举接口。
 * @implementation 从 types.ts 拆出，聚焦协议客户端契约，由 types.ts 显式重导出。
 * @updated 2026-12-26T08:15:00-06:00
 */
import type {
  LspCodeAction,
  LspColorInformation,
  LspCompletionItem,
  LspCompletionList,
  LspCompletionTriggerKind,
  LspDiagnostic,
  LspDocumentHighlight,
  LspDocumentSymbol,
  LspExecuteCommandResponse,
  LspHoverResult,
  LspLocation,
  LspLogEntry,
  LspPrepareRenameResponse,
  LspRange,
  LspServerStatus,
  LspSignatureHelp,
  LspTextEdit,
  LspWorkspaceEdit,
} from '#shared/lsp/index.js';

export type { LspLogEntry };

export type LspNavigationCapability =
  | 'definition'
  | 'references'
  | 'typeDefinition'
  | 'implementation';

export type LspClientCapability = LspNavigationCapability | 'codeAction';

export interface LspBackendClient {
  readonly serverId: string;
  readonly backend: 'stdio' | 'ts-native';
  readonly languageIds: readonly string[];
  readonly root: string;
  readonly projectRoot: string;
  readonly state: LspServerStatus['state'];
  readonly lastError?: string;
  syncDocument(relativePath: string, content: string, version?: number): Promise<void>;
  notifySaved(relativePath: string, content?: string): Promise<void>;
  closeDocument(relativePath: string): Promise<void>;
  ensureFileOpened(relativePath: string): Promise<void>;
  waitForDiagnostics(
    relativePath: string,
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<readonly LspDiagnostic[]>;
  getDiagnostics(relativePath?: string): readonly LspDiagnostic[];
  getDefinition(
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getTypeDefinition?(
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getImplementation?(
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getDocumentHighlights?(
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<readonly LspDocumentHighlight[]>;
  getReferences(
    relativePath: string,
    line: number,
    column: number,
    includeDeclaration?: boolean,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getHover(
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<LspHoverResult | null>;
  getDocumentSymbols?(
    relativePath: string,
    signal?: AbortSignal,
  ): Promise<readonly LspDocumentSymbol[]>;
  getDocumentColors?(
    relativePath: string,
    signal?: AbortSignal,
  ): Promise<readonly LspColorInformation[]>;
  getCompletion?(
    relativePath: string,
    line: number,
    column: number,
    options?: {
      readonly triggerKind?: LspCompletionTriggerKind;
      readonly triggerCharacter?: string;
      readonly signal?: AbortSignal;
      readonly timeoutMs?: number;
    },
  ): Promise<LspCompletionList>;
  resolveCompletionItem?(item: LspCompletionItem, signal?: AbortSignal): Promise<LspCompletionItem>;
  getSignatureHelp?(
    relativePath: string,
    line: number,
    column: number,
    options?: {
      readonly triggerCharacter?: string;
      readonly isRetrigger?: boolean;
      readonly signal?: AbortSignal;
      readonly timeoutMs?: number;
    },
  ): Promise<LspSignatureHelp | null>;
  getCodeActions?(
    relativePath: string,
    range: LspRange,
    options?: { readonly only?: readonly string[]; readonly signal?: AbortSignal },
  ): Promise<readonly LspCodeAction[]>;
  executeCommand?(
    command: string,
    args?: readonly unknown[],
    signal?: AbortSignal,
  ): Promise<LspExecuteCommandResponse>;
  prepareRename?(
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<LspPrepareRenameResponse | null>;
  renameSymbol?(
    relativePath: string,
    line: number,
    column: number,
    newName: string,
    signal?: AbortSignal,
  ): Promise<LspWorkspaceEdit | null>;
  updateConfiguration?(
    settings: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
  ): Promise<void>;
  formatDocument?(
    relativePath: string,
    options?: { readonly tabSize?: number; readonly insertSpaces?: boolean },
    signal?: AbortSignal,
  ): Promise<readonly LspTextEdit[] | null>;
  getLogs?(): readonly LspLogEntry[];
  supportsCapability?(capability: LspClientCapability): boolean;
  hasDiagnosticsAtRange?(relativePath: string, range: LspRange): boolean;
  getStatus(): LspServerStatus;
  dispose(): Promise<void>;
}
