/**
 * @file 基于原版 Monaco createDiffEditor 的统一同步 Diff 编辑器容器组件与会话控制器。
 * @implementation 复用单个 IStandaloneDiffEditor 实例，按 filePath 安全构造独立 original/modified 模型 URI，同路径增量同步文本并在跨路径或卸载时销毁旧模型防泄漏；支持词级高亮（diffAlgorithm: 'advanced'）、Split/Inline、忽略空白、折叠未变更区域与 Atelier 主题实时同步。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { useEffect, useRef, useState } from 'react';
import type * as Monaco from 'monaco-editor';
import { mapFilePathToMonacoLanguage } from '../monaco-lsp/state';
import { normalizeAtelierUriFilePath } from '../monaco-uri';
import type { PrunedMonaco } from './monaco-runtime';
import {
  useMonacoDiffGitExtensions,
  type MonacoDiffGitExtensionsConfig,
} from './use-monaco-diff-git-extensions';

export const DEFAULT_HIDE_UNCHANGED_REGIONS = Object.freeze({
  enabled: true,
  contextLineCount: 3,
  revealLineCount: 20,
});

export interface DirectMonacoDiffUriLike {
  toString(): string;
}

export interface DirectMonacoDiffDisposableLike {
  dispose(): void;
}

export interface DirectMonacoDiffModelLike {
  readonly uri: DirectMonacoDiffUriLike;
  getValue(): string;
  setValue(value: string): void;
  getLanguageId(): string;
  isDisposed(): boolean;
  dispose(): void;
}

export interface DirectMonacoDiffEditorLike<
  TModel extends DirectMonacoDiffModelLike = DirectMonacoDiffModelLike,
> {
  getModel(): { readonly original: TModel; readonly modified: TModel } | null;
  setModel(model: { readonly original: TModel; readonly modified: TModel } | null): void;
  getModifiedEditor(): {
    onDidChangeModelContent(listener: () => void): DirectMonacoDiffDisposableLike;
  };
  updateOptions(options: Record<string, unknown>): void;
  dispose(): void;
}

export interface DirectMonacoDiffApiLike<
  TModel extends DirectMonacoDiffModelLike = DirectMonacoDiffModelLike,
  TEditor extends DirectMonacoDiffEditorLike<TModel> = DirectMonacoDiffEditorLike<TModel>,
> {
  readonly Uri: {
    from(components: {
      readonly scheme: string;
      readonly authority?: string;
      readonly path: string;
    }): DirectMonacoDiffUriLike;
  };
  readonly editor: {
    getModel(uri: DirectMonacoDiffUriLike): TModel | null;
    createModel(value: string, language?: string, uri?: DirectMonacoDiffUriLike): TModel;
    createDiffEditor(container: unknown, options: Record<string, unknown>): TEditor;
    setModelLanguage(model: TModel, languageId: string): void;
    setTheme(themeName: string): void;
  };
}

export interface DirectMonacoDiffOptionsInput {
  readonly renderSideBySide?: boolean;
  readonly ignoreTrimWhitespace?: boolean;
  readonly hideUnchangedRegions?: boolean;
  readonly readOnly?: boolean;
}

export function buildMonacoDiffEditorOptions(
  input: DirectMonacoDiffOptionsInput,
): Monaco.editor.IStandaloneDiffEditorConstructionOptions {
  const hideUnchangedRegions = input.hideUnchangedRegions ?? true;
  return {
    automaticLayout: true,
    diffAlgorithm: 'advanced',
    renderSideBySide: input.renderSideBySide ?? true,
    ignoreTrimWhitespace: input.ignoreTrimWhitespace ?? false,
    hideUnchangedRegions: hideUnchangedRegions
      ? {
          enabled: DEFAULT_HIDE_UNCHANGED_REGIONS.enabled,
          contextLineCount: DEFAULT_HIDE_UNCHANGED_REGIONS.contextLineCount,
          revealLineCount: DEFAULT_HIDE_UNCHANGED_REGIONS.revealLineCount,
        }
      : { enabled: false },
    readOnly: input.readOnly ?? true,
    originalEditable: false,
    scrollBeyondLastLine: false,
    smoothScrolling: false,
    fontSize: 13,
    lineHeight: 20,
    fontFamily: "var(--font-mono, 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace)",
    fontLigatures: false,
    renderOverviewRuler: true,
    fixedOverflowWidgets: true,
    unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: true },
  };
}

let nextDiffSessionId = 0;

export function buildDiffModelUris(
  monaco: Pick<DirectMonacoDiffApiLike, 'Uri'>,
  filePath: string,
  projectId?: string,
  sessionId?: string,
): { readonly original: DirectMonacoDiffUriLike; readonly modified: DirectMonacoDiffUriLike } {
  const normalized = normalizeAtelierUriFilePath(filePath || 'diff.txt');
  const baseAuthority = projectId ? encodeURIComponent(projectId) : 'local';
  const authority = sessionId
    ? `${baseAuthority}--${encodeURIComponent(sessionId)}`
    : baseAuthority;
  const path = `/${normalized}`;
  return {
    original: monaco.Uri.from({
      scheme: 'atelier-diff-original',
      authority,
      path,
    }),
    modified: monaco.Uri.from({
      scheme: 'atelier-diff-modified',
      authority,
      path,
    }),
  };
}

export function resolveDiffLanguage(filePath: string, language?: string): string {
  const explicit = (language ?? '').trim();
  if (explicit) return explicit;
  return mapFilePathToMonacoLanguage(filePath);
}

export interface DirectMonacoDiffSessionSyncParams {
  readonly filePath: string;
  readonly originalValue: string;
  readonly modifiedValue: string;
  readonly language?: string;
  readonly projectId?: string;
}

export interface DirectMonacoDiffSession<
  TEditor extends DirectMonacoDiffEditorLike = DirectMonacoDiffEditorLike,
> {
  readonly editor: TEditor;
  sync(next: DirectMonacoDiffSessionSyncParams): void;
  updateOptions(options: Record<string, unknown> | undefined): void;
  updateTheme(theme: string | undefined): void;
  dispose(): void;
}

function getOrCreateDiffModel<TModel extends DirectMonacoDiffModelLike>(
  monaco: DirectMonacoDiffApiLike<TModel, DirectMonacoDiffEditorLike<TModel>>,
  uri: DirectMonacoDiffUriLike,
  value: string,
  language: string,
): TModel {
  const existing = monaco.editor.getModel(uri);
  if (existing && !existing.isDisposed()) {
    if (existing.getValue() !== value) {
      existing.setValue(value);
    }
    if (existing.getLanguageId() !== language) {
      monaco.editor.setModelLanguage(existing, language);
    }
    return existing;
  }
  return monaco.editor.createModel(value, language, uri);
}

function disposeModelPair<TModel extends DirectMonacoDiffModelLike>(
  pair: { readonly original: TModel; readonly modified: TModel } | null,
): void {
  if (!pair) return;
  if (!pair.original.isDisposed()) pair.original.dispose();
  if (!pair.modified.isDisposed()) pair.modified.dispose();
}

export interface CreateDirectMonacoDiffSessionParams<
  TModel extends DirectMonacoDiffModelLike,
  TEditor extends DirectMonacoDiffEditorLike<TModel>,
  TMonaco extends DirectMonacoDiffApiLike<TModel, TEditor>,
> extends DirectMonacoDiffSessionSyncParams {
  readonly monaco: TMonaco;
  readonly container: unknown;
  readonly theme?: string;
  readonly options?: Monaco.editor.IStandaloneDiffEditorConstructionOptions;
  readonly onChange?: (nextModifiedValue: string) => void;
  readonly onMount?: (editor: TEditor, monaco: TMonaco) => void;
}

/**
 * Pure lifecycle controller for a single reusable Monaco DiffEditor instance.
 * Swaps and disposes original/modified text models cleanly on filePath changes and unmount.
 */
export function createDirectMonacoDiffSession<
  TModel extends DirectMonacoDiffModelLike,
  TEditor extends DirectMonacoDiffEditorLike<TModel>,
  TMonaco extends DirectMonacoDiffApiLike<TModel, TEditor>,
>(
  params: CreateDirectMonacoDiffSessionParams<TModel, TEditor, TMonaco>,
): DirectMonacoDiffSession<TEditor> {
  const { monaco, container } = params;
  const sessionId = `s${++nextDiffSessionId}`;
  let disposed = false;
  let suppressChange = false;
  let currentKey = `${params.projectId ?? 'local'}::${params.filePath}`;

  const createPair = (next: DirectMonacoDiffSessionSyncParams) => {
    const lang = resolveDiffLanguage(next.filePath, next.language);
    const uris = buildDiffModelUris(monaco, next.filePath, next.projectId, sessionId);
    const original = getOrCreateDiffModel(monaco, uris.original, next.originalValue, lang);
    const modified = getOrCreateDiffModel(monaco, uris.modified, next.modifiedValue, lang);
    return { original, modified };
  };

  const editor = monaco.editor.createDiffEditor(container, {
    ...params.options,
    ...(params.theme ? { theme: params.theme } : {}),
  });

  let activePair: { readonly original: TModel; readonly modified: TModel } | null =
    createPair(params);
  suppressChange = true;
  editor.setModel(activePair);
  suppressChange = false;

  const modifiedEditor = editor.getModifiedEditor();
  const changeSubscription = modifiedEditor.onDidChangeModelContent(() => {
    if (disposed || suppressChange || !activePair || activePair.modified.isDisposed()) return;
    params.onChange?.(activePair.modified.getValue());
  });

  params.onMount?.(editor, monaco);

  return {
    editor,
    sync(next) {
      if (disposed) return;
      const nextKey = `${next.projectId ?? 'local'}::${next.filePath}`;
      const lang = resolveDiffLanguage(next.filePath, next.language);

      if (nextKey === currentKey && activePair) {
        suppressChange = true;
        try {
          if (!activePair.original.isDisposed()) {
            if (activePair.original.getValue() !== next.originalValue) {
              activePair.original.setValue(next.originalValue);
            }
            if (activePair.original.getLanguageId() !== lang) {
              monaco.editor.setModelLanguage(activePair.original, lang);
            }
          }
          if (!activePair.modified.isDisposed()) {
            if (activePair.modified.getValue() !== next.modifiedValue) {
              activePair.modified.setValue(next.modifiedValue);
            }
            if (activePair.modified.getLanguageId() !== lang) {
              monaco.editor.setModelLanguage(activePair.modified, lang);
            }
          }
        } finally {
          suppressChange = false;
        }
        return;
      }

      const prevPair = activePair;
      currentKey = nextKey;
      suppressChange = true;
      try {
        const nextPair = createPair(next);
        activePair = nextPair;
        editor.setModel(nextPair);
        disposeModelPair(prevPair);
      } finally {
        suppressChange = false;
      }
    },
    updateOptions(options) {
      if (disposed || !options) return;
      editor.updateOptions(options);
    },
    updateTheme(theme) {
      if (disposed || !theme) return;
      monaco.editor.setTheme(theme);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      changeSubscription.dispose();
      const pairToDispose = activePair;
      activePair = null;
      editor.setModel(null);
      editor.dispose();
      disposeModelPair(pairToDispose);
    },
  };
}

export interface DirectMonacoDiffEditorProps {
  readonly originalValue: string;
  readonly modifiedValue: string;
  readonly filePath: string;
  readonly language?: string;
  readonly projectId?: string;
  readonly renderSideBySide?: boolean;
  readonly ignoreTrimWhitespace?: boolean;
  readonly hideUnchangedRegions?: boolean;
  readonly readOnly?: boolean;
  readonly height?: string | number;
  readonly className?: string;
  readonly onChange?: (nextModifiedValue: string) => void;
  readonly onMount?: (editor: Monaco.editor.IStandaloneDiffEditor, monaco: PrunedMonaco) => void;
  /** Optional Git workbench extensions (hunk actions, conflict CodeLens, blame gutter, Ask AI). */
  readonly gitExtensions?: MonacoDiffGitExtensionsConfig;
  /** Optional pre-configured Monaco runtime passed by CodeDiffEditor to avoid extra async hops. */
  readonly monaco?: PrunedMonaco;
}

export function DirectMonacoDiffEditor({
  originalValue,
  modifiedValue,
  filePath,
  language,
  projectId,
  renderSideBySide = true,
  ignoreTrimWhitespace = false,
  hideUnchangedRegions = true,
  readOnly = true,
  height = '100%',
  className,
  onChange,
  onMount,
  gitExtensions,
  monaco: monacoProp,
}: DirectMonacoDiffEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<DirectMonacoDiffSession<
    Monaco.editor.IStandaloneDiffEditor & DirectMonacoDiffEditorLike<Monaco.editor.ITextModel>
  > | null>(null);
  const [mounted, setMounted] = useState<{
    readonly editor: Monaco.editor.IStandaloneDiffEditor;
    readonly monaco: PrunedMonaco;
  } | null>(null);

  useMonacoDiffGitExtensions(
    mounted?.editor ?? null,
    mounted?.monaco ?? null,
    filePath,
    gitExtensions,
  );

  const latestSyncRef = useRef<DirectMonacoDiffSessionSyncParams>({
    filePath,
    originalValue,
    modifiedValue,
    language,
    projectId,
  });
  latestSyncRef.current = { filePath, originalValue, modifiedValue, language, projectId };

  const latestOptionsRef = useRef<DirectMonacoDiffOptionsInput>({
    renderSideBySide,
    ignoreTrimWhitespace,
    hideUnchangedRegions,
    readOnly,
  });
  latestOptionsRef.current = {
    renderSideBySide,
    ignoreTrimWhitespace,
    hideUnchangedRegions,
    readOnly,
  };

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onMountRef = useRef(onMount);
  onMountRef.current = onMount;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let disposeThemeObserver: (() => void) | null = null;

    const mountWith = (
      monacoInstance: PrunedMonaco,
      observeTheme: (m: PrunedMonaco) => () => void,
      themeName: string,
    ) => {
      if (cancelled) return;
      disposeThemeObserver = observeTheme(monacoInstance);
      const syncParams = latestSyncRef.current;
      const options = buildMonacoDiffEditorOptions(latestOptionsRef.current);

      const session = createDirectMonacoDiffSession<
        Monaco.editor.ITextModel,
        Monaco.editor.IStandaloneDiffEditor & DirectMonacoDiffEditorLike<Monaco.editor.ITextModel>,
        PrunedMonaco &
          DirectMonacoDiffApiLike<
            Monaco.editor.ITextModel,
            Monaco.editor.IStandaloneDiffEditor &
              DirectMonacoDiffEditorLike<Monaco.editor.ITextModel>
          >
      >({
        monaco: monacoInstance as PrunedMonaco &
          DirectMonacoDiffApiLike<
            Monaco.editor.ITextModel,
            Monaco.editor.IStandaloneDiffEditor &
              DirectMonacoDiffEditorLike<Monaco.editor.ITextModel>
          >,
        container,
        filePath: syncParams.filePath,
        originalValue: syncParams.originalValue,
        modifiedValue: syncParams.modifiedValue,
        language: syncParams.language,
        projectId: syncParams.projectId,
        theme: themeName,
        options,
        onChange: (next) => onChangeRef.current?.(next),
        onMount: (editor, m) => {
          setMounted({ editor, monaco: m });
          onMountRef.current?.(editor, m);
        },
      });

      sessionRef.current = session;
    };

    if (monacoProp) {
      void import('../monaco-theme-sync')
        .then((themeMod) => {
          mountWith(
            monacoProp,
            themeMod.observeAtelierMonacoTheme,
            themeMod.ATELIER_MONACO_THEME_NAME,
          );
        })
        .catch(() => {
          if (cancelled) return;
        });
    } else {
      void Promise.all([import('../monaco-setup'), import('../monaco-theme-sync')])
        .then(([setupMod, themeMod]) => {
          mountWith(
            setupMod.ensureMonacoConfigured(),
            themeMod.observeAtelierMonacoTheme,
            themeMod.ATELIER_MONACO_THEME_NAME,
          );
        })
        .catch(() => {
          if (cancelled) return;
        });
    }

    return () => {
      cancelled = true;
      setMounted(null);
      sessionRef.current?.dispose();
      sessionRef.current = null;
      disposeThemeObserver?.();
      disposeThemeObserver = null;
    };
  }, [monacoProp]);

  useEffect(() => {
    sessionRef.current?.sync({
      filePath,
      originalValue,
      modifiedValue,
      language,
      projectId,
    });
  }, [filePath, language, modifiedValue, originalValue, projectId]);

  useEffect(() => {
    sessionRef.current?.updateOptions(
      buildMonacoDiffEditorOptions({
        renderSideBySide,
        ignoreTrimWhitespace,
        hideUnchangedRegions,
        readOnly,
      }) as Record<string, unknown>,
    );
  }, [hideUnchangedRegions, ignoreTrimWhitespace, readOnly, renderSideBySide]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        width: '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        position: 'relative',
      }}
    />
  );
}
