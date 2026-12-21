/**
 * @file 定义服务端 LSP 引擎内部适配器、单实例客户端与管理器接口。
 * @implementation 抽象 stdio JSON-RPC 客户端与内置 TypeScript Language Service 兜底实现，统一生命周期、文档同步、诊断缓存与查询接口。
 * @updated 2026-12-21T01:40:00-08:00
 */
import type {
  LspDiagnostic,
  LspDiagnosticsEvent,
  LspDiagnosticsListResponse,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
  LspServerStatus,
  LspSeverity,
  LspStatusSummary,
} from '#shared/lsp/index.js';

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
  getStatus(): LspServerStatus;
  dispose(): Promise<void>;
}

export interface LspServerSpawnSpec {
  readonly serverId: string;
  readonly backend: 'stdio' | 'ts-native';
  readonly languageIds: readonly string[];
  readonly root: string;
  readonly command?: string;
  readonly args?: readonly string[];
}

export interface LspServerAdapter {
  readonly id: string;
  readonly languageIds: readonly string[];
  readonly extensions: readonly string[];
  resolveRoot(absoluteFilePath: string, projectRoot: string): Promise<string | null>;
  resolveSpawn(root: string, projectRoot: string): Promise<LspServerSpawnSpec | null>;
}

export interface LspManagerOptions {
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly emitDiagnostics?: (event: LspDiagnosticsEvent) => void;
  readonly adapters?: readonly LspServerAdapter[];
  readonly idleTimeoutMs?: number;
  readonly brokenCooldownMs?: number;
  readonly createStdioClient?: (options: {
    spec: LspServerSpawnSpec;
    projectId: string;
    projectRoot: string;
    onDiagnostics: (event: LspDiagnosticsEvent) => void;
    onBroken: (reason: string) => void;
  }) => Promise<LspBackendClient>;
}

export interface LspManager {
  getStatus(projectId: string): LspStatusSummary;
  getDiagnostics(
    projectId: string,
    options?: {
      readonly path?: string;
      readonly severity?: LspSeverity | 'all';
      readonly limit?: number;
      readonly waitMs?: number;
      readonly signal?: AbortSignal;
    },
  ): Promise<LspDiagnosticsListResponse>;
  getDefinition(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getReferences(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    includeDeclaration?: boolean,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getHover(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<LspHoverResult | null>;
  getDocumentSymbols(
    projectId: string,
    relativePath: string,
    signal?: AbortSignal,
  ): Promise<readonly LspDocumentSymbol[]>;
  syncDocument(
    projectId: string,
    relativePath: string,
    content: string,
    version?: number,
  ): Promise<void>;
  notifySaved(projectId: string, relativePath: string, content?: string): Promise<void>;
  closeDocument(projectId: string, relativePath: string): Promise<void>;
  disposeProject(projectId: string): Promise<void>;
  disposeAll(): Promise<void>;
}
