/**
 * @file 维护 Monaco LSP 桥接的共享状态注册表、语言映射与 WorkspaceEdit 拆分工具。
 * @implementation 集中管理模型上下文、宿主绑定、已注册语言集合及跨模型编辑分区逻辑，供补全、诊断、导航与生命周期子模块共享。
 * @updated 2026-12-26T03:22:00-06:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import { buildAtelierModelUri, isExternalVirtualPath, parseAtelierModelUri } from '../monaco-uri';
import type { getLspCodeActions } from '@/api/lsp';
import {
  isBackendLspSupported,
  MONACO_FORMATTABLE_LANGUAGES,
  resolveMonacoLanguageId,
  type LspCompletionItem,
  type LspDiagnostic,
  type LspLocation,
  type DynamicLspLanguageRule,
  type LspWorkspaceEdit,
  type LspWorkspaceFileEdit,
  type ResolveMonacoLanguageOptions,
} from '@shared/lsp';

export const ATELIER_LSP_MARKER_OWNER = 'atelier-lsp';

export interface RegisteredCompletionProviderEntry {
  disposable: Monaco.IDisposable;
  triggersKey: string;
}

export const completionProvidersByMonaco = new WeakMap<
  PrunedMonaco,
  Map<string, RegisteredCompletionProviderEntry>
>();

export const delegatedCompletionServerIds = new Map<string, number>();

export interface OpenLocationMeta {
  readonly origin?: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
  };
  readonly fromPeek?: boolean;
}

export interface MonacoModelLspContext {
  readonly projectId: string;
  readonly filePath: string;
  readonly editor?: Monaco.editor.IStandaloneCodeEditor;
  readonly onOpenLocation?: (location: LspLocation, meta?: OpenLocationMeta) => void;
  readonly manageDiagnostics?: boolean;
}

export interface InternalModelLspContext extends MonacoModelLspContext {
  readonly flushSyncNow: () => Promise<void>;
  readonly getCodeActions?: typeof getLspCodeActions;
}

export interface HostEditorLspBinding {
  readonly projectId: string;
  readonly filePath: string;
  readonly editor?: Monaco.editor.IStandaloneCodeEditor;
  readonly onOpenLocation: (location: LspLocation, meta?: OpenLocationMeta) => void;
}

export interface MarkerSeverityLike {
  readonly MarkerSeverity: {
    readonly Hint: Monaco.MarkerSeverity;
    readonly Info: Monaco.MarkerSeverity;
    readonly Warning: Monaco.MarkerSeverity;
    readonly Error: Monaco.MarkerSeverity;
  };
}

export interface SharedModelLspEntry {
  readonly projectId: string;
  readonly filePath: string;
  refCount: number;
  disposed: boolean;
  readonly scheduleSync: (content: string) => void;
  readonly flushSyncNow: () => Promise<void>;
  readonly cancelSync: () => void;
  readonly applyDiagnostics: (diagnostics: readonly LspDiagnostic[]) => void;
  readonly teardown: () => void;
}

export const modelContexts = new WeakMap<Monaco.editor.ITextModel, InternalModelLspContext>();
export const sharedModelLspEntries = new WeakMap<Monaco.editor.ITextModel, SharedModelLspEntry>();
export const completionRawItems = new WeakMap<
  Monaco.languages.CompletionItem,
  { projectId: string; filePath: string; raw: LspCompletionItem }
>();
export const hostBindingsByProject = new Map<string, Set<HostEditorLspBinding>>();
export const hostBindingByEditor = new WeakMap<Monaco.editor.ICodeEditor, HostEditorLspBinding>();
export const baseServicesRegistered = new WeakSet<PrunedMonaco>();
export const registeredLspProviderLanguages = new WeakMap<PrunedMonaco, Set<string>>();
export const registeredFormattingProviderLanguages = new WeakMap<PrunedMonaco, Set<string>>();

export function getModelLspContext(
  model: Monaco.editor.ITextModel,
): MonacoModelLspContext | undefined {
  const direct = modelContexts.get(model);
  if (direct) return direct;
  const parsed = resolveModelProjectAndPath(model);
  return parsed ? { projectId: parsed.projectId, filePath: parsed.filePath } : undefined;
}

export function isBackendLspFile(
  filePath?: string,
  language?: string,
  dynamicRules?: readonly DynamicLspLanguageRule[],
): boolean {
  return isBackendLspSupported(filePath, language, dynamicRules);
}

export function mapFilePathToMonacoLanguage(
  filePath?: string,
  explicitLanguage?: string,
  options?: ResolveMonacoLanguageOptions,
): string {
  return resolveMonacoLanguageId(filePath, explicitLanguage, options);
}

export { MONACO_FORMATTABLE_LANGUAGES };

export function resolveModelProjectAndPath(model: Monaco.editor.ITextModel): {
  readonly projectId: string;
  readonly filePath: string;
  readonly flushSyncNow?: () => Promise<void>;
} | null {
  const ctx = modelContexts.get(model);
  if (ctx) {
    if (isExternalVirtualPath(ctx.filePath)) return null;
    return { projectId: ctx.projectId, filePath: ctx.filePath, flushSyncNow: ctx.flushSyncNow };
  }
  const parsed = parseAtelierModelUri(model.uri);
  if (!parsed) return null;
  return { projectId: parsed.projectId, filePath: parsed.relPath };
}

export function partitionWorkspaceEditByOpenModels(
  monaco: Pick<typeof Monaco, 'Uri' | 'editor'>,
  projectId: string,
  edit: LspWorkspaceEdit,
): {
  readonly openEdits: Monaco.languages.IWorkspaceTextEdit[];
  readonly closedChanges: LspWorkspaceFileEdit[];
} {
  const openModels = typeof monaco.editor.getModels === 'function' ? monaco.editor.getModels() : [];
  const openUriSet = new Set(openModels.map((m) => m.uri.toString()));
  const openEdits: Monaco.languages.IWorkspaceTextEdit[] = [];
  const closedChanges: LspWorkspaceFileEdit[] = [];

  for (const fileEdit of edit.changes) {
    const uri = buildAtelierModelUri(monaco, projectId, fileEdit.path);
    if (openUriSet.has(uri.toString())) {
      for (const te of fileEdit.edits) {
        openEdits.push({
          resource: uri,
          versionId: undefined,
          textEdit: {
            range: {
              startLineNumber: te.range.line,
              startColumn: te.range.column,
              endLineNumber: te.range.endLine,
              endColumn: te.range.endColumn,
            },
            text: te.newText,
          },
        });
      }
    } else {
      closedChanges.push(fileEdit);
    }
  }

  return { openEdits, closedChanges };
}
