/**
 * @file 封装 CodeViewerSurface 激活标签页的流式/普通文件加载、外部只读文件读取与媒体文件 stat 同步。
 * @implementation 按 projectId 与 filePath 隔离异步竞态，自动取消过期 worker 流订阅并更新 editorTabs 共享缓冲区。
 * @updated 2026-12-26T19:22:00-08:00
 */
import {
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { AtelierHostSDK, AtelierHostWorkerStreamSubscription } from '@atelier/plugin-sdk';
import type { EditorTabEntry } from '../editor-tabs-store';
import { isOversizedMediaFile, type classifyEditorFile } from '../media-preview-utils';
import type { PluginMessageKey } from '../i18n';
import type { EditorTabsActions, FileStatResponse, ReadFileResponse } from '../types';
import {
  isDependencyReadOnlyPath,
  isNotFoundFileError,
  type ConflictState,
  type PendingHistoryNav,
} from './types';

export interface UseActiveTabLoaderOptions {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly editorTabs: EditorTabsActions;
  readonly filePath: string;
  readonly activeTab: EditorTabEntry | undefined;
  readonly paramPath: string;
  readonly paramHighlightLine: number;
  readonly paramHighlightColumn: number;
  readonly refreshSeq: number;
  readonly reloadNonce: number;
  readonly isMediaPreviewActive: boolean;
  readonly isCustomViewerActive: boolean;
  readonly isLoaded: boolean;
  readonly isDirty: boolean;
  readonly fileMeta: ReturnType<typeof classifyEditorFile>;
  readonly rawMediaUrl: string | null;
  readonly loadGenRef: MutableRefObject<number>;
  readonly lastReloadNonceRef: MutableRefObject<number>;
  readonly savingRef: MutableRefObject<boolean>;
  readonly savingAllRef: MutableRefObject<boolean>;
  readonly savedInCurrentLoadRef: MutableRefObject<boolean>;
  readonly pendingHistoryNavRef: MutableRefObject<PendingHistoryNav | null>;
  readonly handleDeletedHistoryTargetRef: MutableRefObject<
    ((pending: PendingHistoryNav) => void) | null
  >;
  readonly setStreaming: Dispatch<SetStateAction<boolean>>;
  readonly setStatPending: Dispatch<SetStateAction<boolean>>;
  readonly setSaving: Dispatch<SetStateAction<boolean>>;
  readonly setError: Dispatch<SetStateAction<string>>;
  readonly setMediaLoading: Dispatch<SetStateAction<boolean>>;
  readonly setMediaError: Dispatch<SetStateAction<string>>;
  readonly setMediaOversized: Dispatch<SetStateAction<boolean>>;
  readonly setReadOnlyPaths: Dispatch<SetStateAction<ReadonlySet<string>>>;
  readonly setConflictsByPath: Dispatch<SetStateAction<Readonly<Record<string, ConflictState>>>>;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function useActiveTabLoader(opts: UseActiveTabLoaderOptions): void {
  const {
    projectId,
    sdk,
    editorTabs,
    filePath,
    activeTab,
    paramPath,
    paramHighlightLine,
    paramHighlightColumn,
    refreshSeq,
    reloadNonce,
    isMediaPreviewActive,
    isCustomViewerActive,
    isLoaded,
    isDirty,
    fileMeta,
    rawMediaUrl,
    loadGenRef,
    lastReloadNonceRef,
    savingRef,
    savingAllRef,
    savedInCurrentLoadRef,
    pendingHistoryNavRef,
    handleDeletedHistoryTargetRef,
    setStreaming,
    setStatPending,
    setSaving,
    setError,
    setMediaLoading,
    setMediaError,
    setMediaOversized,
    setReadOnlyPaths,
    setConflictsByPath,
    t,
  } = opts;

  const isLoadedRef = useRef(isLoaded);
  isLoadedRef.current = isLoaded;

  // Load file content from disk only when the active tab is not yet loaded or explicitly reloaded.
  useEffect(() => {
    const isExplicitReload = reloadNonce !== lastReloadNonceRef.current;
    lastReloadNonceRef.current = reloadNonce;

    if (!filePath) {
      setStreaming(false);
      setStatPending(false);
      setError('');
      setMediaLoading(false);
      setMediaError('');
      setMediaOversized(false);
      return;
    }

    const shouldSkipTextLoad =
      isMediaPreviewActive ||
      (isCustomViewerActive && fileMeta.isMedia && !fileMeta.supportsSourceToggle);
    if (shouldSkipTextLoad) {
      setStreaming(false);
      setStatPending(false);
      setError('');
      setMediaError('');
      setMediaOversized(false);

      if (fileMeta.supportsSourceToggle && isDirty) {
        setMediaLoading(false);
        return;
      }

      if (!rawMediaUrl) {
        setMediaLoading(false);
        setMediaError(t('editor.mediaLoadFailed'));
        return;
      }

      loadGenRef.current += 1;
      const currentGen = loadGenRef.current;
      const abortController = new AbortController();
      setMediaLoading(true);

      void fetch(rawMediaUrl, { method: 'HEAD', signal: abortController.signal })
        .then((headRes) => {
          if (abortController.signal.aborted || loadGenRef.current !== currentGen) return;
          if (headRes.status === 413) {
            if (!fileMeta.exemptFromSizeLimit) {
              setMediaOversized(true);
            }
            setMediaLoading(false);
            return;
          }
          if (!headRes.ok) {
            setMediaError(
              `HTTP ${headRes.status}${headRes.statusText ? ` ${headRes.statusText}` : ''}`,
            );
            setMediaLoading(false);
            return;
          }
          const lenHeader = headRes.headers.get('content-length');
          const parsedSize = lenHeader ? Number.parseInt(lenHeader, 10) : NaN;
          const lastModified = headRes.headers.get('last-modified');
          const parsedMtime = lastModified ? Date.parse(lastModified) : NaN;
          if (Number.isFinite(parsedSize) && parsedSize >= 0) {
            editorTabs.updateStat(filePath, {
              fileSize: parsedSize,
              mtimeMs: Number.isFinite(parsedMtime) ? parsedMtime : undefined,
            });
            if (!fileMeta.exemptFromSizeLimit && isOversizedMediaFile(parsedSize)) {
              setMediaOversized(true);
              setMediaLoading(false);
              return;
            }
          }
          if (headRes.headers.get('x-atelier-read-only') === '1') {
            setReadOnlyPaths((prev) => {
              if (prev.has(filePath)) return prev;
              const next = new Set(prev);
              next.add(filePath);
              return next;
            });
          }
          setMediaLoading(false);
        })
        .catch((err) => {
          if (abortController.signal.aborted || loadGenRef.current !== currentGen) return;
          setMediaError(err instanceof Error ? err.message : String(err));
          setMediaLoading(false);
        });

      return () => {
        abortController.abort();
      };
    }

    setMediaLoading(false);
    setMediaError('');
    setMediaOversized(false);

    if (isLoadedRef.current && !isExplicitReload) {
      setStreaming(false);
      setStatPending(false);
      setError('');
      return;
    }

    loadGenRef.current += 1;
    const currentGen = loadGenRef.current;
    savedInCurrentLoadRef.current = false;
    if (!savingAllRef.current) {
      savingRef.current = false;
      setSaving(false);
    }

    let alive = true;
    let subscription: AtelierHostWorkerStreamSubscription | null = null;
    const chunks: string[] = [];
    setConflictsByPath((prev) => {
      if (!(filePath in prev)) return prev;
      const next = { ...prev };
      delete next[filePath];
      return next;
    });
    setError('');
    setStreaming(true);
    setStatPending(true);

    const directReadFn = sdk.workbench?.files?.readContent;

    const load = async () => {
      // Fast path: direct HTTP GET /api/projects/:id/file via Host SDK (~2-5ms, never blocked by worker IPC queue).
      if (typeof directReadFn === 'function') {
        try {
          const res = await directReadFn({ path: filePath, projectId });
          if (!alive || loadGenRef.current !== currentGen) return;
          if (res.ok && res.data) {
            const text = String(res.data.text ?? '');
            const byteSize = new TextEncoder().encode(text).byteLength;
            if (pendingHistoryNavRef.current?.path === filePath) {
              pendingHistoryNavRef.current = null;
            }
            editorTabs.markLoaded(filePath, text, { forceReload: true });
            if (!savedInCurrentLoadRef.current) {
              editorTabs.updateStat(filePath, {
                fileSize: byteSize,
                mtimeMs:
                  typeof res.data.mtimeMs === 'number' && Number.isFinite(res.data.mtimeMs)
                    ? res.data.mtimeMs
                    : undefined,
              });
            }
            if (res.data.readOnly) {
              setReadOnlyPaths((prev) => {
                if (prev.has(filePath)) return prev;
                const next = new Set(prev);
                next.add(filePath);
                return next;
              });
            }
            setStreaming(false);
            setStatPending(false);
            return;
          }
          if (!res.ok) {
            if (res.reason === 'aborted') return;
            const errMsg = res.message || 'Failed to read file';
            if (
              pendingHistoryNavRef.current?.path === filePath &&
              isNotFoundFileError(errMsg, res.reason)
            ) {
              const pending = pendingHistoryNavRef.current;
              pendingHistoryNavRef.current = null;
              setStreaming(false);
              setStatPending(false);
              handleDeletedHistoryTargetRef.current?.(pending);
              return;
            }
            setStreaming(false);
            setStatPending(false);
            setError(errMsg);
            return;
          }
        } catch (err) {
          if (!alive || loadGenRef.current !== currentGen) return;
          const errMsg = err instanceof Error ? err.message : String(err);
          if (pendingHistoryNavRef.current?.path === filePath && isNotFoundFileError(errMsg)) {
            const pending = pendingHistoryNavRef.current;
            pendingHistoryNavRef.current = null;
            setStreaming(false);
            setStatPending(false);
            handleDeletedHistoryTargetRef.current?.(pending);
            return;
          }
          setStreaming(false);
          setStatPending(false);
          setError(errMsg);
          return;
        }
      }

      // Fallback path for older hosts without sdk.workbench.files.readContent.
      void sdk.worker
        .call<FileStatResponse>('fs.stat', { path: filePath }, { projectId })
        .then((st) => {
          if (!alive || loadGenRef.current !== currentGen || savedInCurrentLoadRef.current) return;
          editorTabs.updateStat(filePath, {
            fileSize: st?.size !== undefined ? Number(st.size) || 0 : undefined,
            mtimeMs:
              typeof st?.mtimeMs === 'number' && Number.isFinite(st.mtimeMs)
                ? st.mtimeMs
                : undefined,
          });
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive && loadGenRef.current === currentGen) setStatPending(false);
        });

      try {
        const sub = await sdk.worker.openStream<string>(
          'stream.readFileChunks',
          { path: filePath },
          {
            onChunk: (chunk) => {
              if (!alive) return;
              chunks.push(String(chunk));
            },
            onEnd: () => {
              if (!alive) return;
              editorTabs.markLoaded(filePath, chunks.join(''), { forceReload: true });
              setStreaming(false);
            },
            onError: (err) => {
              if (alive) {
                setStreaming(false);
                setError(err?.message || 'Stream error');
              }
            },
          },
          { projectId },
        );
        if (!alive) {
          sub?.cancel();
          return;
        }
        subscription = sub;
      } catch {
        if (!alive) return;
        try {
          const fallback = await sdk.worker.call<ReadFileResponse>(
            'fs.readFile',
            { path: filePath },
            { projectId },
          );
          if (alive) {
            editorTabs.markLoaded(filePath, String(fallback?.content ?? ''), { forceReload: true });
            setStreaming(false);
          }
        } catch (err) {
          if (alive) {
            const errMsg = err instanceof Error ? err.message : String(err);
            if (pendingHistoryNavRef.current?.path === filePath && isNotFoundFileError(errMsg)) {
              const pending = pendingHistoryNavRef.current;
              pendingHistoryNavRef.current = null;
              setStreaming(false);
              handleDeletedHistoryTargetRef.current?.(pending);
              return;
            }
            setStreaming(false);
            setError(errMsg);
          }
        }
      }
    };
    void load();
    return () => {
      alive = false;
      subscription?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    filePath,
    isMediaPreviewActive,
    isCustomViewerActive,
    fileMeta.isMedia,
    fileMeta.supportsSourceToggle,
    rawMediaUrl,
    reloadNonce,
    projectId,
    sdk,
  ]);
}
