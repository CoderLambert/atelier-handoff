/**
 * @file 提供引用计数的 Monaco ITextModelService 覆盖实现，支持跨文件 Peek 懒加载与临时模型自动回收。
 * @implementation 宿主已打开的标签模型返回非拥有引用（dispose 不销毁宿主模型）；缺失 URI 按需拉取并在引用归零后 dispose。
 * @updated 2026-12-23T07:36:00-08:00
 */

export interface MinimalUriLike {
  readonly scheme: string;
  readonly path: string;
  toString(): string;
}

export interface MinimalTextModelLike {
  readonly uri: MinimalUriLike;
  isDisposed(): boolean;
  dispose(): void;
}

export interface MinimalModelReference<TModel extends MinimalTextModelLike = MinimalTextModelLike> {
  readonly object: { readonly textEditorModel: TModel };
  dispose(): void;
}

export interface AtelierTextModelServiceOptions<
  TUri extends MinimalUriLike = MinimalUriLike,
  TModel extends MinimalTextModelLike = MinimalTextModelLike,
> {
  getModel(uri: TUri): TModel | null;
  createModel(value: string, languageId: string, uri: TUri): TModel;
  readProjectFile(projectId: string, relPath: string): Promise<{ readonly text: string }>;
  resolveLanguageId(relPath: string): string;
  parseAtelierUri(uri: TUri): { readonly projectId: string; readonly relPath: string } | null;
}

export interface AtelierTextModelService<
  TUri extends MinimalUriLike = MinimalUriLike,
  TModel extends MinimalTextModelLike = MinimalTextModelLike,
> {
  createModelReference(resource: TUri): Promise<MinimalModelReference<TModel>>;
  canHandleResource(resource: TUri): boolean;
  registerTextModelContentProvider(): { dispose(): void };
}

interface TempModelEntry<TModel extends MinimalTextModelLike> {
  model: TModel;
  refs: number;
}

export function parseAtelierModelUri(
  uri: MinimalUriLike,
): { readonly projectId: string; readonly relPath: string } | null {
  if (!uri || uri.scheme !== 'atelier') return null;
  const raw = uri.toString();
  const match = raw.match(/^atelier:\/\/([^/]+)\/(.+)$/u);
  if (!match) return null;
  try {
    const projectId = decodeURIComponent(match[1] ?? '');
    const relPath = decodeURIComponent(match[2] ?? '');
    if (!projectId || !relPath) return null;
    return { projectId, relPath };
  } catch {
    return null;
  }
}

export function createAtelierTextModelService<
  TUri extends MinimalUriLike = MinimalUriLike,
  TModel extends MinimalTextModelLike = MinimalTextModelLike,
>(
  options: AtelierTextModelServiceOptions<TUri, TModel>,
): AtelierTextModelService<TUri, TModel> {
  const tempEntries = new Map<string, TempModelEntry<TModel>>();
  const inflight = new Map<string, Promise<TModel>>();

  const makeNonOwningRef = (model: TModel): MinimalModelReference<TModel> => ({
    object: { textEditorModel: model },
    dispose: () => undefined,
  });

  const makeOwnedRef = (key: string, entry: TempModelEntry<TModel>): MinimalModelReference<TModel> => {
    entry.refs += 1;
    let released = false;
    return {
      object: { textEditorModel: entry.model },
      dispose: () => {
        if (released) return;
        released = true;
        entry.refs -= 1;
        if (entry.refs <= 0) {
          tempEntries.delete(key);
          if (!entry.model.isDisposed()) {
            entry.model.dispose();
          }
        }
      },
    };
  };

  return {
    canHandleResource(resource: TUri): boolean {
      if (options.getModel(resource)) return true;
      return options.parseAtelierUri(resource) !== null;
    },

    registerTextModelContentProvider() {
      return { dispose: () => undefined };
    },

    async createModelReference(resource: TUri): Promise<MinimalModelReference<TModel>> {
      const key = resource.toString();
      const tempEntry = tempEntries.get(key);
      if (tempEntry && !tempEntry.model.isDisposed()) {
        return makeOwnedRef(key, tempEntry);
      }

      const existing = options.getModel(resource);
      if (existing && !existing.isDisposed()) {
        return makeNonOwningRef(existing);
      }

      const parsed = options.parseAtelierUri(resource);
      if (!parsed) {
        throw new Error(`Model not found: ${key}`);
      }

      let loadPromise = inflight.get(key);
      if (!loadPromise) {
        loadPromise = options
          .readProjectFile(parsed.projectId, parsed.relPath)
          .then((file) => {
            const raceExisting = options.getModel(resource);
            if (raceExisting && !raceExisting.isDisposed()) {
              return raceExisting;
            }
            const raceTemp = tempEntries.get(key);
            if (raceTemp && !raceTemp.model.isDisposed()) {
              return raceTemp.model;
            }
            const model = options.createModel(
              file.text,
              options.resolveLanguageId(parsed.relPath),
              resource,
            );
            tempEntries.set(key, { model, refs: 0 });
            return model;
          })
          .finally(() => {
            inflight.delete(key);
          });
        inflight.set(key, loadPromise);
      }

      const model = await loadPromise;
      const owned = tempEntries.get(key);
      if (owned && owned.model === model) {
        return makeOwnedRef(key, owned);
      }
      return makeNonOwningRef(model);
    },
  };
}
