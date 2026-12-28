/**
 * @file 封装 Monaco 同步挂载会话生命周期控制器与单飞预加载器。
 * @implementation 绕过 @monaco-editor/react 的多轮异步 loader.init() 状态机，直接同步创建/复用 ITextModel 与编辑器实例，提供路径切换、语言/主题/选项更新与资源释放。
 * @updated 2026-12-28T13:31:00-08:00
 */

export interface DirectMonacoUriLike {
  toString(): string;
}

export interface DirectMonacoDisposableLike {
  dispose(): void;
}

export interface DirectMonacoModelLike {
  readonly uri: DirectMonacoUriLike;
  getValue(): string;
  getLanguageId(): string;
  isDisposed(): boolean;
  dispose(): void;
}

export interface DirectMonacoEditorLike {
  getModel(): DirectMonacoModelLike | null;
  setModel(model: DirectMonacoModelLike | null): void;
  getValue(): string;
  updateOptions(options: Record<string, unknown>): void;
  onDidChangeModelContent(listener: (event: unknown) => void): DirectMonacoDisposableLike;
  dispose(): void;
}

export interface DirectMonacoApiLike<
  TEditor extends DirectMonacoEditorLike = DirectMonacoEditorLike,
  TModel extends DirectMonacoModelLike = DirectMonacoModelLike,
> {
  readonly Uri: {
    parse(value: string): DirectMonacoUriLike;
  };
  readonly editor: {
    getModel(uri: DirectMonacoUriLike): TModel | null;
    createModel(value: string, language?: string, uri?: DirectMonacoUriLike): TModel;
    create(
      container: unknown,
      options: Record<string, unknown>,
      overrideServices?: Record<string, unknown>,
    ): TEditor;
    setModelLanguage(model: TModel, languageId: string): void;
    setTheme(themeName: string): void;
  };
}

export interface CreateDirectMonacoSessionParams<
  TMonaco extends DirectMonacoApiLike<TEditor, TModel>,
  TEditor extends DirectMonacoEditorLike = DirectMonacoEditorLike,
  TModel extends DirectMonacoModelLike = DirectMonacoModelLike,
> {
  readonly monaco: TMonaco;
  readonly container: unknown;
  readonly defaultValue?: string;
  readonly language?: string;
  readonly path?: string;
  readonly theme?: string;
  readonly options?: Record<string, unknown>;
  readonly overrideServices?: Record<string, unknown>;
  readonly keepCurrentModel?: boolean;
  readonly onMount?: (editor: TEditor, monaco: TMonaco) => void;
  readonly onChange?: (value: string, event: unknown) => void;
}

export interface DirectMonacoSession<
  TEditor extends DirectMonacoEditorLike = DirectMonacoEditorLike,
> {
  readonly editor: TEditor;
  switchPath(next: {
    readonly path?: string;
    readonly defaultValue?: string;
    readonly language?: string;
  }): void;
  updateLanguage(language: string | undefined): void;
  updateTheme(theme: string | undefined): void;
  updateOptions(options: Record<string, unknown> | undefined): void;
  setKeepCurrentModel(keep: boolean): void;
  dispose(): void;
}

function getOrCreateModel<
  TEditor extends DirectMonacoEditorLike,
  TModel extends DirectMonacoModelLike,
>(
  monaco: DirectMonacoApiLike<TEditor, TModel>,
  params: {
    readonly path?: string;
    readonly defaultValue?: string;
    readonly language?: string;
  },
): TModel {
  if (params.path) {
    const uri = monaco.Uri.parse(params.path);
    const existing = monaco.editor.getModel(uri);
    if (existing && !existing.isDisposed()) {
      return existing;
    }
    return monaco.editor.createModel(params.defaultValue ?? '', params.language, uri);
  }
  return monaco.editor.createModel(params.defaultValue ?? '', params.language);
}

/**
 * Creates a synchronous Monaco editor session directly on top of a pre-bundled monaco API,
 * eliminating multi-render async loader waterfalls while preserving model sharing semantics.
 */
export function createDirectMonacoSession<
  TMonaco extends DirectMonacoApiLike<TEditor, TModel>,
  TEditor extends DirectMonacoEditorLike,
  TModel extends DirectMonacoModelLike,
>(params: CreateDirectMonacoSessionParams<TMonaco, TEditor, TModel>): DirectMonacoSession<TEditor> {
  const { monaco, container, overrideServices } = params;
  let keepCurrentModel = params.keepCurrentModel ?? false;
  let disposed = false;

  const initialModel = getOrCreateModel(monaco, {
    path: params.path,
    defaultValue: params.defaultValue,
    language: params.language,
  });

  const editor = monaco.editor.create(
    container,
    {
      automaticLayout: true,
      ...params.options,
      model: initialModel,
      ...(params.theme ? { theme: params.theme } : {}),
    },
    overrideServices,
  );

  const changeSubscription = editor.onDidChangeModelContent((event) => {
    if (disposed) return;
    params.onChange?.(editor.getValue(), event);
  });

  params.onMount?.(editor, monaco);

  return {
    editor,
    switchPath(next) {
      if (disposed) return;
      const prevModel = editor.getModel() as TModel | null;
      const nextModel = getOrCreateModel(monaco, next);
      if (prevModel !== nextModel) {
        editor.setModel(nextModel);
        if (!keepCurrentModel && prevModel && !prevModel.isDisposed()) {
          prevModel.dispose();
        }
      }
    },
    updateLanguage(language) {
      if (disposed || !language) return;
      const model = editor.getModel() as TModel | null;
      if (model && !model.isDisposed() && model.getLanguageId() !== language) {
        monaco.editor.setModelLanguage(model, language);
      }
    },
    updateTheme(theme) {
      if (disposed || !theme) return;
      monaco.editor.setTheme(theme);
    },
    updateOptions(options) {
      if (disposed || !options) return;
      editor.updateOptions(options);
    },
    setKeepCurrentModel(keep) {
      keepCurrentModel = keep;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      changeSubscription.dispose();
      const currentModel = editor.getModel();
      editor.dispose();
      if (!keepCurrentModel && currentModel && !currentModel.isDisposed()) {
        currentModel.dispose();
      }
    },
  };
}

/**
 * Deduplicates concurrent dynamic-import preloads and clears the cache on rejection so retries work.
 */
export function createSingleFlightPreloader<T>(loader: () => Promise<T>): () => Promise<T> {
  let inflight: Promise<T> | null = null;
  return () => {
    if (inflight) return inflight;
    inflight = loader().catch((err) => {
      inflight = null;
      throw err;
    });
    return inflight;
  };
}
