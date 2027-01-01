/**
 * @file 定义宿主 LSP 诊断、语义导航、补全/签名提示、状态查询与受控文件保存的跨端共享契约与 Zod Schema。
 * @implementation 统一使用工作区相对路径与 1-based 行列号，供服务端、前端 sdk.workbench.diagnostics、Monaco 适配层与 Agent MCP 工具复用，保持零 Node/React 依赖。
 * @updated 2027-01-01T16:56:40+08:00
 */
import { z } from 'zod';

export const lspSeverityValues = ['error', 'warning', 'info', 'hint'] as const;
export type LspSeverity = (typeof lspSeverityValues)[number];
export const lspSeveritySchema = z.enum(lspSeverityValues);

export const lspDiagnosticSchema = z.looseObject({
  path: z.string(),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
  severity: lspSeveritySchema,
  code: z.union([z.string(), z.number()]).optional(),
  source: z.string().optional(),
  serverId: z.string().optional(),
  message: z.string(),
});
export type LspDiagnostic = z.infer<typeof lspDiagnosticSchema>;

export const lspLocationSchema = z.looseObject({
  path: z.string(),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
  preview: z.string().optional(),
  displayPath: z.string().optional(),
  readOnly: z.boolean().optional(),
});
export type LspLocation = z.infer<typeof lspLocationSchema>;

export const lspRangeSchema = z.looseObject({
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
});
export type LspRange = z.infer<typeof lspRangeSchema>;

export const lspTextEditSchema = z.looseObject({
  range: lspRangeSchema,
  newText: z.string(),
});
export type LspTextEdit = z.infer<typeof lspTextEditSchema>;

export const lspHoverResultSchema = z.looseObject({
  contents: z.string(),
  range: lspRangeSchema.optional(),
});
export type LspHoverResult = z.infer<typeof lspHoverResultSchema>;

export const lspDocumentHighlightKindSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type LspDocumentHighlightKind = z.infer<typeof lspDocumentHighlightKindSchema>;

export const lspDocumentHighlightSchema = z.looseObject({
  range: lspRangeSchema,
  kind: lspDocumentHighlightKindSchema.optional(),
});
export type LspDocumentHighlight = z.infer<typeof lspDocumentHighlightSchema>;

export const lspCompletionTriggerKindSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type LspCompletionTriggerKind = z.infer<typeof lspCompletionTriggerKindSchema>;

export const lspCompletionItemSchema = z.looseObject({
  label: z.string(),
  kind: z.number().int().min(1).max(25).optional(),
  detail: z.string().optional(),
  documentation: z.string().optional(),
  sortText: z.string().optional(),
  filterText: z.string().optional(),
  insertText: z.string().optional(),
  insertTextFormat: z.union([z.literal(1), z.literal(2)]).optional(),
  preselect: z.boolean().optional(),
  deprecated: z.boolean().optional(),
  textEdit: lspTextEditSchema.optional(),
  additionalTextEdits: z.array(lspTextEditSchema).optional(),
  commitCharacters: z.array(z.string()).optional(),
  serverId: z.string().optional(),
  resolveData: z.unknown().optional(),
});
export type LspCompletionItem = z.infer<typeof lspCompletionItemSchema>;

export const lspCompletionListSchema = z.looseObject({
  isIncomplete: z.boolean(),
  items: z.array(lspCompletionItemSchema),
});
export type LspCompletionList = z.infer<typeof lspCompletionListSchema>;

export const lspParameterInfoSchema = z.looseObject({
  label: z.union([z.string(), z.tuple([z.number().int().min(0), z.number().int().min(0)])]),
  documentation: z.string().optional(),
});
export type LspParameterInfo = z.infer<typeof lspParameterInfoSchema>;

export const lspSignatureInfoSchema = z.looseObject({
  label: z.string(),
  documentation: z.string().optional(),
  parameters: z.array(lspParameterInfoSchema).optional(),
  activeParameter: z.number().int().min(0).optional(),
});
export type LspSignatureInfo = z.infer<typeof lspSignatureInfoSchema>;

export const lspSignatureHelpSchema = z.looseObject({
  signatures: z.array(lspSignatureInfoSchema),
  activeSignature: z.number().int().min(0).optional(),
  activeParameter: z.number().int().min(0).optional(),
});
export type LspSignatureHelp = z.infer<typeof lspSignatureHelpSchema>;

export const lspDocumentSymbolSchema = z.looseObject({
  name: z.string(),
  detail: z.string().optional(),
  kind: z.number().int().min(1).max(26),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
  depth: z.number().int().min(0),
});
export type LspDocumentSymbol = z.infer<typeof lspDocumentSymbolSchema>;

export const lspDocumentSymbolsRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
});
export type LspDocumentSymbolsRequest = z.infer<typeof lspDocumentSymbolsRequestSchema>;

export const lspServerStateValues = ['idle', 'starting', 'ready', 'unavailable', 'broken'] as const;
export type LspServerState = (typeof lspServerStateValues)[number];
export const lspServerStateSchema = z.enum(lspServerStateValues);

export const lspServerStatusSchema = z.looseObject({
  serverId: z.string(),
  backend: z.enum(['stdio', 'ts-native']),
  languageIds: z.array(z.string()),
  root: z.string(),
  state: lspServerStateSchema,
  errorCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  lastError: z.string().optional(),
  completionTriggerCharacters: z.array(z.string()).optional(),
});
export type LspServerStatus = z.infer<typeof lspServerStatusSchema>;

export const lspProgressKindValues = ['starting', 'indexing', 'querying'] as const;
export type LspProgressKind = (typeof lspProgressKindValues)[number];
export const lspProgressKindSchema = z.enum(lspProgressKindValues);

export const lspProgressPhaseValues = ['begin', 'report', 'end'] as const;
export type LspProgressPhase = (typeof lspProgressPhaseValues)[number];
export const lspProgressPhaseSchema = z.enum(lspProgressPhaseValues);

export const lspProgressItemSchema = z.looseObject({
  serverId: z.string(),
  token: z.string(),
  kind: lspProgressKindSchema,
  title: z.string(),
  message: z.string().optional(),
  percentage: z.number().min(0).max(100).optional(),
  startedAt: z.number().int().min(0).optional(),
});
export type LspProgressItem = z.infer<typeof lspProgressItemSchema>;

export const lspProgressEventSchema = z.looseObject({
  projectId: z.string(),
  serverId: z.string(),
  token: z.string(),
  phase: lspProgressPhaseSchema,
  kind: lspProgressKindSchema,
  title: z.string(),
  message: z.string().optional(),
  percentage: z.number().min(0).max(100).optional(),
});
export type LspProgressEvent = z.infer<typeof lspProgressEventSchema>;

export const lspStatusSummarySchema = z.looseObject({
  projectId: z.string(),
  servers: z.array(lspServerStatusSchema),
  totalErrors: z.number().int().min(0),
  totalWarnings: z.number().int().min(0),
  activeProgress: z.array(lspProgressItemSchema).optional(),
});
export type LspStatusSummary = z.infer<typeof lspStatusSummarySchema>;

export const lspDiagnosticsListResponseSchema = z.looseObject({
  projectId: z.string(),
  path: z.string().optional(),
  total: z.number().int().min(0),
  truncated: z.boolean(),
  diagnostics: z.array(lspDiagnosticSchema),
});
export type LspDiagnosticsListResponse = z.infer<typeof lspDiagnosticsListResponseSchema>;

export const lspDiagnosticsEventSchema = z.looseObject({
  projectId: z.string(),
  path: z.string(),
  errorCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  diagnostics: z.array(lspDiagnosticSchema),
});
export type LspDiagnosticsEvent = z.infer<typeof lspDiagnosticsEventSchema>;

export const lspPositionRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
});
export type LspPositionRequest = z.infer<typeof lspPositionRequestSchema>;

export const lspCompletionRequestSchema = lspPositionRequestSchema.extend({
  triggerKind: lspCompletionTriggerKindSchema.optional(),
  triggerCharacter: z.string().max(4).optional(),
  serverId: z.string().trim().min(1).max(80).optional(),
  excludeServerIds: z.array(z.string().trim().min(1).max(80)).max(16).optional(),
});
export type LspCompletionRequest = z.infer<typeof lspCompletionRequestSchema>;

export const lspCompletionResolveRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  item: lspCompletionItemSchema,
});
export type LspCompletionResolveRequest = z.infer<typeof lspCompletionResolveRequestSchema>;

export const lspSignatureHelpRequestSchema = lspPositionRequestSchema.extend({
  triggerCharacter: z.string().max(4).optional(),
  isRetrigger: z.boolean().optional(),
});
export type LspSignatureHelpRequest = z.infer<typeof lspSignatureHelpRequestSchema>;

export const lspPathEntrySchema = z.looseObject({
  name: z.string(),
  kind: z.enum(['file', 'directory']),
});
export type LspPathEntry = z.infer<typeof lspPathEntrySchema>;

export const lspPathEntriesRequestSchema = z.object({
  fromPath: z.string().trim().min(1).max(1000),
  dirPrefix: z.string().max(500).default('.'),
});
export type LspPathEntriesRequest = z.infer<typeof lspPathEntriesRequestSchema>;

export const lspPathEntriesResponseSchema = z.looseObject({
  entries: z.array(lspPathEntrySchema),
});
export type LspPathEntriesResponse = z.infer<typeof lspPathEntriesResponseSchema>;

export const lspReferencesRequestSchema = lspPositionRequestSchema.extend({
  includeDeclaration: z.boolean().optional(),
});
export type LspReferencesRequest = z.infer<typeof lspReferencesRequestSchema>;

export const lspSyncDocumentRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  content: z.string().max(2 * 1024 * 1024),
  version: z.number().int().min(1).optional(),
});
export type LspSyncDocumentRequest = z.infer<typeof lspSyncDocumentRequestSchema>;

export const lspCloseDocumentRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
});
export type LspCloseDocumentRequest = z.infer<typeof lspCloseDocumentRequestSchema>;

const textSaveRequestSchema = z.object({
  encoding: z.undefined().optional(),
  path: z.string().trim().min(1).max(1000),
  content: z.string().max(2 * 1024 * 1024),
  expectedMtimeMs: z.number().finite().nonnegative().optional(),
});
export const saveProjectFileRequestSchema = z.union([
  textSaveRequestSchema,
  textSaveRequestSchema.extend({
    encoding: z.literal('base64'),
    expectedVersion: z.string().min(1).max(200),
    content: z
      .string()
      .min(4)
      .max(4 * Math.ceil((16 * 1024 * 1024) / 3)),
    expectedMtimeMs: z.number().finite().nonnegative(),
  }),
]);
export type SaveProjectFileRequest = z.infer<typeof saveProjectFileRequestSchema>;

export const saveProjectFileResponseSchema = z.looseObject({
  path: z.string(),
  mtimeMs: z.number().finite().nonnegative(),
  bytesWritten: z.number().int().min(0),
  version: z.string().optional(),
});
export type SaveProjectFileResponse = z.infer<typeof saveProjectFileResponseSchema>;

export const readProjectFileResponseSchema = z.looseObject({
  path: z.string(),
  text: z.string(),
  mtimeMs: z.number().finite().nonnegative(),
  byteSize: z.number().int().min(0).optional(),
  readOnly: z.boolean().optional(),
});
export type ReadProjectFileResponse = z.infer<typeof readProjectFileResponseSchema>;

export const lspFormatRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  content: z
    .string()
    .max(2 * 1024 * 1024)
    .optional(),
  tabSize: z.number().int().min(1).max(8).optional(),
  insertSpaces: z.boolean().optional(),
});
export type LspFormatRequest = z.infer<typeof lspFormatRequestSchema>;

export const lspFormatResponseSchema = z.looseObject({
  formatted: z.boolean(),
  formatterId: z.string().optional(),
  edits: z.array(lspTextEditSchema),
  error: z.string().optional(),
});
export type LspFormatResponse = z.infer<typeof lspFormatResponseSchema>;

export const lspWorkspaceFileEditSchema = z.looseObject({
  path: z.string().trim().min(1).max(1000),
  edits: z.array(lspTextEditSchema),
  createIfMissing: z.boolean().optional(),
});
export type LspWorkspaceFileEdit = z.infer<typeof lspWorkspaceFileEditSchema>;

export const lspWorkspaceEditSchema = z.looseObject({
  changes: z.array(lspWorkspaceFileEditSchema),
});
export type LspWorkspaceEdit = z.infer<typeof lspWorkspaceEditSchema>;

export const lspCommandSchema = z.looseObject({
  title: z.string(),
  command: z.string().trim().min(1).max(300),
  arguments: z.array(z.unknown()).max(32).optional(),
});
export type LspCommand = z.infer<typeof lspCommandSchema>;

export const lspCodeActionSchema = z.looseObject({
  title: z.string(),
  kind: z.string().optional(),
  isPreferred: z.boolean().optional(),
  edit: lspWorkspaceEditSchema.optional(),
  command: lspCommandSchema.optional(),
  serverId: z.string().optional(),
});
export type LspCodeAction = z.infer<typeof lspCodeActionSchema>;

export const lspExecuteCommandRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  serverId: z.string().trim().min(1).max(100).optional(),
  command: z.string().trim().min(1).max(300),
  arguments: z.array(z.unknown()).max(32).optional(),
});
export type LspExecuteCommandRequest = z.infer<typeof lspExecuteCommandRequestSchema>;

export const lspExecuteCommandResponseSchema = z.looseObject({
  edit: lspWorkspaceEditSchema.optional(),
  result: z.unknown().optional(),
});
export type LspExecuteCommandResponse = z.infer<typeof lspExecuteCommandResponseSchema>;

export const lspCodeActionRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  range: lspRangeSchema,
  only: z.array(z.string()).max(16).optional(),
});
export type LspCodeActionRequest = z.infer<typeof lspCodeActionRequestSchema>;

export const lspPrepareRenameResponseSchema = z.looseObject({
  range: lspRangeSchema,
  placeholder: z.string().optional(),
});
export type LspPrepareRenameResponse = z.infer<typeof lspPrepareRenameResponseSchema>;

export const lspRenameRequestSchema = lspPositionRequestSchema.extend({
  newName: z.string().trim().min(1).max(200),
});
export type LspRenameRequest = z.infer<typeof lspRenameRequestSchema>;

export const lspApplyWorkspaceEditRequestSchema = z.object({
  changes: z.array(lspWorkspaceFileEditSchema).max(200),
  excludePaths: z.array(z.string().trim().min(1).max(1000)).max(200).optional(),
});
export type LspApplyWorkspaceEditRequest = z.infer<typeof lspApplyWorkspaceEditRequestSchema>;

export const lspApplyWorkspaceEditResponseSchema = z.looseObject({
  appliedPaths: z.array(z.string()),
  skippedPaths: z.array(z.string()),
});
export type LspApplyWorkspaceEditResponse = z.infer<typeof lspApplyWorkspaceEditResponseSchema>;

export const lspColorSchema = z.looseObject({
  red: z.number().min(0).max(1),
  green: z.number().min(0).max(1),
  blue: z.number().min(0).max(1),
  alpha: z.number().min(0).max(1),
});
export type LspColor = z.infer<typeof lspColorSchema>;

export const lspColorInformationSchema = z.looseObject({
  range: lspRangeSchema,
  color: lspColorSchema,
});
export type LspColorInformation = z.infer<typeof lspColorInformationSchema>;

export const lspDocumentColorsRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
});
export type LspDocumentColorsRequest = z.infer<typeof lspDocumentColorsRequestSchema>;

export const lspLogEntrySchema = z.object({
  timestamp: z.string(),
  source: z.enum(['stderr', 'logMessage', 'showMessage']),
  level: z.enum(['error', 'warning', 'info', 'log']).optional(),
  message: z.string(),
});
export type LspLogEntry = z.infer<typeof lspLogEntrySchema>;

export const lspLogsResponseSchema = z.object({
  logs: z.array(lspLogEntrySchema),
});
export type LspLogsResponse = z.infer<typeof lspLogsResponseSchema>;

export const lspOxlintScanResponseSchema = z.looseObject({
  projectId: z.string(),
  totalFiles: z.number().int().min(0),
  errorCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  diagnosticCount: z.number().int().min(0),
  durationMs: z.number().int().min(0),
  diagnostics: z.array(lspDiagnosticSchema),
});
export type LspOxlintScanResponse = z.infer<typeof lspOxlintScanResponseSchema>;

export const lspOxlintClearResponseSchema = z.looseObject({
  projectId: z.string(),
  clearedFiles: z.number().int().min(0),
});
export type LspOxlintClearResponse = z.infer<typeof lspOxlintClearResponseSchema>;
