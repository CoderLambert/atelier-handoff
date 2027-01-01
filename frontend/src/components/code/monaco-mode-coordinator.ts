/**
 * @file 协调 Monaco 0.58 内置语言 Worker 格式化权责、保存前自动修复（Auto-Fix on Save）与受控格式化（Format on Save）。
 * @implementation 外部格式化器启用时让权内置格式化；自动修复、格式化和返回文本均绑定保存发起时的模型，目标失效返回 null。
 * @updated 2027-01-01T19:40:00+08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from './monaco/monaco-runtime';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import { resolveExtensionLanguageId } from '@shared/lsp';
import type { LspFormatResponse } from '@shared/lsp';
import { formatLspDocument } from '@/api/lsp';
import { mapLspTextEditsToMonaco } from './monaco-lsp-completion-mappers';
import {
  runLspAutoFixAll,
  type AutoFixAllDependencies,
  type AutoFixAllResult,
  type AutoFixEditorLike,
} from './monaco-autofix';

const DEFAULT_AUTO_FIX_ON_SAVE_TIMEOUT_MS = 1_500;
export const DEFAULT_FORMAT_ON_SAVE_TIMEOUT_MS = 4_000;
const AUTO_FIX_ON_SAVE_KINDS: readonly string[] = ['source.addMissingImports', 'source.fixAll'];

interface FormattingModeConfigLike {
  readonly documentFormattingEdits?: boolean;
  readonly documentRangeFormattingEdits?: boolean;
  readonly diagnostics?: boolean;
  readonly completionItems?: boolean;
  readonly hovers?: boolean;
  readonly documentSymbols?: boolean;
}

interface ModeConfigDefaultsLike<T extends FormattingModeConfigLike = FormattingModeConfigLike> {
  readonly modeConfiguration?: T;
  setModeConfiguration?: (config: T) => void;
}

function isFormatterAvailable(item: EditorExtensionsSnapshot['items'][number]): boolean {
  if (item.manifest.kind !== 'formatter' || !item.effectiveEnabled) return false;
  if (!item.manifest.installable) {
    return item.installState !== 'not-installed' && item.installState !== 'failed';
  }
  return item.installState === 'installed' || item.installState === 'workspace-local';
}

function getEnabledFormatterLanguages(snapshot: EditorExtensionsSnapshot | null): Set<string> {
  const langs = new Set<string>();
  if (!snapshot) return langs;
  for (const item of snapshot.items) {
    if (!isFormatterAvailable(item)) continue;
    for (const lang of item.manifest.languages) {
      langs.add(lang);
    }
  }
  return langs;
}

function isBackendLspExtensionActive(
  snapshot: EditorExtensionsSnapshot | null,
  extensionId: string,
): boolean {
  if (!snapshot) return false;
  const item = snapshot.items.find((entry) => entry.manifest.id === extensionId);
  if (!item || item.manifest.kind !== 'lsp-server' || !item.effectiveEnabled) return false;
  if (item.runtimeState === 'broken' || item.runtimeState === 'unavailable') return false;
  if (!item.manifest.installable) {
    return item.installState !== 'not-installed' && item.installState !== 'failed';
  }
  return item.installState === 'installed' || item.installState === 'workspace-local';
}

function setBuiltinModeCoordination<T extends FormattingModeConfigLike>(
  defaults: ModeConfigDefaultsLike<T> | undefined,
  formattingEnabled: boolean,
  languageFeaturesEnabled: boolean,
): void {
  if (!defaults || typeof defaults.setModeConfiguration !== 'function') return;
  const prev = defaults.modeConfiguration;
  if (
    prev?.documentFormattingEdits === formattingEnabled &&
    prev?.documentRangeFormattingEdits === formattingEnabled &&
    prev?.diagnostics === languageFeaturesEnabled &&
    prev?.completionItems === languageFeaturesEnabled &&
    prev?.hovers === languageFeaturesEnabled &&
    prev?.documentSymbols === languageFeaturesEnabled
  ) {
    return;
  }
  defaults.setModeConfiguration({
    ...(prev ?? ({} as T)),
    documentFormattingEdits: formattingEnabled,
    documentRangeFormattingEdits: formattingEnabled,
    diagnostics: languageFeaturesEnabled,
    completionItems: languageFeaturesEnabled,
    hovers: languageFeaturesEnabled,
    documentSymbols: languageFeaturesEnabled,
  });
}

/**
 * Yields Monaco's built-in CSS/SCSS/LESS/HTML/JSON formatting providers whenever an
 * external formatter (Oxfmt/Prettier/Biome) is enabled, and yields built-in diagnostics,
 * completions, hovers, and symbols whenever the corresponding backend LSP is active.
 */
export function syncMonacoBuiltinFormattingCoordination(
  monaco: PrunedMonaco,
  snapshot: EditorExtensionsSnapshot | null,
): void {
  const externalLangs = getEnabledFormatterLanguages(snapshot);
  const cssLspActive = isBackendLspExtensionActive(snapshot, 'lsp.css');
  const htmlLspActive = isBackendLspExtensionActive(snapshot, 'lsp.html');
  const jsonLspActive = isBackendLspExtensionActive(snapshot, 'lsp.json');
  setBuiltinModeCoordination(monaco.css?.cssDefaults, !externalLangs.has('css'), !cssLspActive);
  setBuiltinModeCoordination(monaco.css?.scssDefaults, !externalLangs.has('scss'), !cssLspActive);
  setBuiltinModeCoordination(monaco.css?.lessDefaults, !externalLangs.has('less'), !cssLspActive);
  setBuiltinModeCoordination(monaco.html?.htmlDefaults, !externalLangs.has('html'), !htmlLspActive);
  setBuiltinModeCoordination(
    monaco.json?.jsonDefaults,
    !externalLangs.has('json') && !externalLangs.has('jsonc'),
    !jsonLspActive,
  );
}

export function inferExtensionLanguageFromPath(
  filePath?: string,
  monacoLanguage?: string,
): string | null {
  return resolveExtensionLanguageId(filePath, monacoLanguage);
}

function isFormatterEligibleForSave(item: EditorExtensionsSnapshot['items'][number]): boolean {
  if (item.manifest.kind !== 'formatter' || !item.effectiveEnabled) return false;
  // For non-installable system CLI formatters (shfmt/gofmt/rustfmt/ruff), let the backend
  // resolve PATH live so newly installed CLIs work immediately even if the client snapshot
  // was cached before installation.
  if (!item.manifest.installable) {
    return item.installState !== 'failed';
  }
  return item.installState === 'installed' || item.installState === 'workspace-local';
}

function isLspEligibleForAutoFixOnSave(item: EditorExtensionsSnapshot['items'][number]): boolean {
  if (item.manifest.kind !== 'lsp-server' || !item.effectiveEnabled) return false;
  if (item.runtimeState === 'broken' || item.runtimeState === 'unavailable') return false;
  if (!item.manifest.installable) {
    return item.installState !== 'failed';
  }
  return item.installState === 'installed' || item.installState === 'workspace-local';
}

export function shouldAutoFixOnSave(
  snapshot: EditorExtensionsSnapshot | null,
  filePath?: string,
  monacoLanguage?: string,
): boolean {
  if (!snapshot || !filePath) return false;
  const lang = inferExtensionLanguageFromPath(filePath, monacoLanguage);
  if (!lang) return false;
  const matching = snapshot.items.filter(
    (item) => isLspEligibleForAutoFixOnSave(item) && item.manifest.languages.includes(lang),
  );
  if (matching.length === 0) return false;
  const withFixSetting = matching.filter(
    (item) =>
      typeof item.effectiveSettings.fixOnSave === 'boolean' ||
      item.manifest.settingsSchema?.some((field) => field.key === 'fixOnSave'),
  );
  const candidates = withFixSetting.length > 0 ? withFixSetting : matching;
  return candidates.some((item) => item.effectiveSettings.fixOnSave !== false);
}

export function shouldFormatOnSave(
  snapshot: EditorExtensionsSnapshot | null,
  filePath?: string,
  monacoLanguage?: string,
): boolean {
  if (!snapshot || !filePath) return false;
  const lang = inferExtensionLanguageFromPath(filePath, monacoLanguage);
  if (!lang) return false;
  return snapshot.items.some(
    (item) =>
      isFormatterEligibleForSave(item) &&
      item.manifest.languages.includes(lang) &&
      item.effectiveSettings.formatOnSave !== false,
  );
}

interface RunAutoFixOnSaveOptions {
  readonly editor: AutoFixEditorLike;
  readonly projectId: string;
  readonly filePath: string;
  readonly snapshot: EditorExtensionsSnapshot | null;
  readonly monacoLanguage?: string;
  readonly timeoutMs?: number;
  readonly deps: AutoFixAllDependencies;
}

/**
 * Runs LSP Auto-Fix on Save (`source.addMissingImports` + `source.fixAll`, without destructive
 * `quickfix` fallback that could delete newly inserted unused declarations) within a strict
 * timeout budget (default 1.5s). Never throws or blocks save.
 */
async function runAutoFixOnSave(options: RunAutoFixOnSaveOptions): Promise<AutoFixAllResult> {
  const { editor, projectId, filePath, snapshot, monacoLanguage, deps } = options;
  const model = editor.getModel();
  if (!model || model.isDisposed()) {
    return { status: 'stale', appliedCount: 0 };
  }
  if (!shouldAutoFixOnSave(snapshot, filePath, monacoLanguage)) {
    return { status: 'noop', appliedCount: 0 };
  }

  try {
    return await runLspAutoFixAll(
      {
        projectId,
        filePath,
        editor,
        model,
        kinds: AUTO_FIX_ON_SAVE_KINDS,
        includeQuickFixFallback: false,
        timeoutMs: options.timeoutMs ?? DEFAULT_AUTO_FIX_ON_SAVE_TIMEOUT_MS,
        editSource: 'atelier.autoFixOnSave',
      },
      deps,
    );
  } catch {
    // Silent degradation: never block file save when LSP is unavailable or errors out.
    return { status: 'noop', appliedCount: 0 };
  }
}

export interface RunFormatOnSaveOptions {
  readonly editor: Pick<
    Monaco.editor.IStandaloneCodeEditor,
    'getModel' | 'getValue' | 'executeEdits'
  >;
  readonly projectId: string;
  readonly filePath: string;
  readonly snapshot: EditorExtensionsSnapshot | null;
  readonly monacoLanguage?: string;
  readonly flushSyncNow?: () => Promise<void>;
  readonly timeoutMs?: number;
  readonly formatRequest?: (
    projectId: string,
    request: {
      readonly path: string;
      readonly content: string;
      readonly tabSize?: number;
      readonly insertSpaces?: boolean;
    },
    signal?: AbortSignal,
  ) => Promise<LspFormatResponse>;
  readonly onFormatError?: (info: {
    readonly formatterId?: string;
    readonly message: string;
  }) => void;
}

/**
 * Runs Format on Save before a single file write:
 * 1. Flushes pending LSP sync (if any);
 * 2. Requests edits with a 4000ms hard timeout;
 * 3. Applies edits via executeEdits only if model versionId is unchanged (preserving cursor & Undo stack);
 * 4. Always returns the final editor value without blocking save on timeout or formatter failure.
 */
export async function runFormatOnSave(options: RunFormatOnSaveOptions): Promise<string> {
  const { editor, projectId, filePath, snapshot, monacoLanguage } = options;
  const model = editor.getModel();
  if (!model || model.isDisposed()) {
    return editor.getValue();
  }

  if (!shouldFormatOnSave(snapshot, filePath, monacoLanguage)) {
    return editor.getValue();
  }

  const versionBefore = model.getVersionId();
  const contentBefore = model.getValue();
  const modelOpts = typeof model.getOptions === 'function' ? model.getOptions() : undefined;

  const ac = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_FORMAT_ON_SAVE_TIMEOUT_MS;
  const timer = setTimeout(() => ac.abort(), timeoutMs);

  try {
    // Formatters receive `contentBefore` directly in the HTTP body and never depend on
    // LSP document sync. Fire flushSyncNow without blocking so a slow or cold-starting
    // language server (e.g. bash-language-server) cannot starve the format budget.
    if (options.flushSyncNow) {
      void Promise.resolve(options.flushSyncNow()).catch(() => undefined);
    }

    const requestFn = options.formatRequest ?? formatLspDocument;
    const response = await requestFn(
      projectId,
      {
        path: filePath,
        content: contentBefore,
        ...(typeof modelOpts?.tabSize === 'number' ? { tabSize: modelOpts.tabSize } : {}),
        ...(typeof modelOpts?.insertSpaces === 'boolean'
          ? { insertSpaces: modelOpts.insertSpaces }
          : {}),
      },
      ac.signal,
    );

    if (!ac.signal.aborted && response.error) {
      options.onFormatError?.({
        ...(response.formatterId ? { formatterId: response.formatterId } : {}),
        message: response.error,
      });
    } else if (
      !ac.signal.aborted &&
      response.edits.length > 0 &&
      !model.isDisposed() &&
      editor.getModel() === model &&
      model.getVersionId() === versionBefore
    ) {
      const monacoEdits = (mapLspTextEditsToMonaco(response.edits) ?? []).map((edit) => ({
        range: edit.range,
        text: edit.text,
        forceMoveMarkers: true,
      }));
      editor.executeEdits('atelier.formatOnSave', monacoEdits);
    }
  } catch {
    // Non-blocking fallback: save proceeds with current buffer if formatter times out or fails.
  } finally {
    clearTimeout(timer);
  }

  return model.isDisposed() ? contentBefore : model.getValue();
}

interface SnippetControllerLike {
  isInSnippet?: () => boolean;
  cancel?: (resetSelection?: boolean) => void;
}

function cancelActiveSnippetSession(editor: { getContribution?: (id: string) => unknown }): void {
  const controller = editor.getContribution?.('snippetController2') as SnippetControllerLike | null;
  if (controller?.isInSnippet?.()) {
    controller.cancel?.(true);
  }
}

export interface RunSavePipelineOptions {
  readonly editor: Pick<
    Monaco.editor.IStandaloneCodeEditor,
    'getModel' | 'getValue' | 'executeEdits' | 'pushUndoStop'
  > & { readonly getContribution?: (id: string) => unknown };
  readonly projectId: string;
  readonly filePath: string;
  readonly snapshot: EditorExtensionsSnapshot | null;
  readonly monacoLanguage?: string;
  readonly autoFixDeps?: AutoFixAllDependencies;
  readonly autoFixTimeoutMs?: number;
  readonly formatTimeoutMs?: number;
  readonly flushSyncNow?: () => Promise<void>;
  readonly formatRequest?: RunFormatOnSaveOptions['formatRequest'];
  readonly onFormatError?: RunFormatOnSaveOptions['onFormatError'];
}

/**
 * Executes the pre-save pipeline in strict order:
 * 1. Auto-Fix on Save (`source.addMissingImports` + `source.fixAll`, 1.5s budget, silent fallback)
 * 2. Format on Save (reads the post-AutoFix model buffer and versionId)
 * 3. Returns the final buffer text, or null when the original model is no longer active.
 */
export async function runSavePipeline(options: RunSavePipelineOptions): Promise<string | null> {
  const { editor, projectId, filePath, snapshot, monacoLanguage, autoFixDeps } = options;
  const target = editor.getModel();
  if (!target || target.isDisposed()) return null;

  // Exit any active snippet tabstop session before save-pipeline edits run so executeEdits
  // never leaves Monaco stranded in a zombie snippet mode that suppresses quick suggestions.
  cancelActiveSnippetSession(editor);

  if (autoFixDeps) {
    await runAutoFixOnSave({
      editor,
      projectId,
      filePath,
      snapshot,
      monacoLanguage,
      timeoutMs: options.autoFixTimeoutMs,
      deps: autoFixDeps,
    });
  }

  // Auto-fix may have awaited an LSP response while the editor switched files.
  if (target.isDisposed() || editor.getModel() !== target) return null;
  const value = await runFormatOnSave({
    editor,
    projectId,
    filePath,
    snapshot,
    monacoLanguage,
    flushSyncNow: options.flushSyncNow,
    timeoutMs: options.formatTimeoutMs,
    formatRequest: options.formatRequest,
    onFormatError: options.onFormatError,
  });
  return !target.isDisposed() && editor.getModel() === target ? value : null;
}
