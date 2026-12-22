/**
 * @file 协调 Monaco 0.58 内置语言 Worker 格式化权责与保存前受控格式化（Format on Save）。
 * @implementation 当 Prettier/Biome 等外部格式化器启用时动态让权 monaco.css/html/json 的内置格式化器，并提供带 2500ms 硬超时、model version 竞态校验与单次 executeEdits 撤销栈保护的 runFormatOnSave。
 * @updated 2026-12-22T03:18:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import type { LspFormatResponse } from '@shared/lsp';
import { formatLspDocument } from '@/api/lsp';
import { mapLspTextEditsToMonaco } from './monaco-lsp-completion-mappers';

export const DEFAULT_FORMAT_ON_SAVE_TIMEOUT_MS = 2_500;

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
 * external formatter (Prettier/Biome) is enabled, and yields built-in diagnostics,
 * completions, hovers, and symbols whenever the corresponding backend LSP is active.
 */
export function syncMonacoBuiltinFormattingCoordination(
  monaco: typeof Monaco,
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
  const lower = (filePath ?? '').toLowerCase();
  if (lower.endsWith('.tsx')) return 'typescriptreact';
  if (lower.endsWith('.jsx')) return 'javascriptreact';
  if (/\.(?:ts|mts|cts)$/u.test(lower)) return 'typescript';
  if (/\.(?:js|mjs|cjs)$/u.test(lower)) return 'javascript';
  if (lower.endsWith('.jsonc')) return 'jsonc';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.scss')) return 'scss';
  if (lower.endsWith('.less')) return 'less';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.md') || lower.endsWith('.mdx')) return 'markdown';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml';
  if (lower.endsWith('.graphql') || lower.endsWith('.gql')) return 'graphql';
  if (lower.endsWith('.py') || lower.endsWith('.pyi')) return 'python';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.c') || lower.endsWith('.h')) return 'c';
  if (/\.(?:cc|cpp|cxx|hh|hpp|hxx)$/u.test(lower)) return 'cpp';
  if (lower.endsWith('.java')) return 'java';
  if (lower.endsWith('.toml')) return 'toml';
  if (lower.endsWith('.sh') || lower.endsWith('.bash') || lower.endsWith('.zsh')) return 'shell';
  return monacoLanguage || null;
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
      isFormatterAvailable(item) &&
      item.manifest.languages.includes(lang) &&
      item.effectiveSettings.formatOnSave !== false,
  );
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
}

/**
 * Runs Format on Save before a single file write:
 * 1. Flushes pending LSP sync (if any);
 * 2. Requests edits with a 2500ms hard timeout;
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
    if (options.flushSyncNow) {
      await Promise.race([
        options.flushSyncNow(),
        new Promise<void>((resolve) => {
          ac.signal.addEventListener('abort', () => resolve(), { once: true });
        }),
      ]);
    }
    if (
      ac.signal.aborted ||
      model.isDisposed() ||
      editor.getModel() !== model ||
      model.getVersionId() !== versionBefore
    ) {
      return model.isDisposed() ? contentBefore : model.getValue();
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

    if (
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
