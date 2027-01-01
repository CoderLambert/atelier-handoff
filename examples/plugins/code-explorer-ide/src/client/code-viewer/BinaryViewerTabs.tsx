/**
 * @file Keeps each visited binary editor attached to its open tab until close or unload.
 * @implementation Holds iframe-local edits across tab switches and exposes revocable document-scoped callbacks.
 * @updated 2027-01-01T16:56:40+08:00
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AtelierHostSDK, AtelierRegisteredFileViewer } from '@atelier/plugin-sdk';
import { classifyEditorFile } from '../media-preview-utils';
import { basename, type EditorTabsActions } from '../types';
import { usePluginI18n } from '../i18n';
import { canWriteBinaryPath, isBinaryDraft, readBinaryDocument } from './binary-document';

interface DocumentProps {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly tabs: EditorTabsActions;
  readonly path: string;
  readonly viewer: AtelierRegisteredFileViewer;
  readonly saveTab: (path: string, content: string) => Promise<boolean>;
  readonly reloadNonce: number;
}

function BinaryViewer({ projectId, sdk, tabs, path, viewer, saveTab, reloadNonce }: DocumentProps) {
  const { t } = usePluginI18n();
  const [error, setError] = useState('');
  const latest = useRef({ tabs, saveTab });
  latest.current = { tabs, saveTab };
  const mounted = useRef(false);
  const session = useRef(Symbol());
  const previousNonce = useRef(reloadNonce);
  const [loading, setLoading] = useState(false);
  const viewerId = viewer.id;
  const pluginId = viewer.pluginId;
  const rawUrl = sdk.workbench.files.getRawUrl?.({ path, projectId }) ?? null;
  const buffer = tabs.groupsState.buffers[path];
  const binary = buffer?.binary;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const force = reloadNonce !== previousNonce.current;
    previousNonce.current = reloadNonce;
    const current = latest.current.tabs.getBuffer(path);
    if (!rawUrl || !projectId) {
      setError(t('editor.mediaLoadFailed'));
      return;
    }
    if (!force && current?.binary?.viewerId === viewerId && current.binary.pluginId === pluginId)
      return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    void readBinaryDocument(rawUrl, controller.signal, t)
      .then((snapshot) => {
        if (controller.signal.aborted || sdk.context.getActiveProjectId() !== projectId) return;
        latest.current.tabs.updateBuffer(path, (buf) =>
          !force && buf.binary
            ? buf
            : {
                ...buf,
                loaded: false,
                isDirty: false,
                savedContent: '',
                draftContent: '',
                externalChange: undefined,
                mtimeMs: snapshot.mtimeMs,
                fileSize: snapshot.size,
                binary: {
                  version: snapshot.version,
                  viewerId,
                  pluginId,
                  saved: snapshot.base64,
                  draft: snapshot.base64,
                  readOnly:
                    snapshot.readOnly || viewer.binary !== 'editable' || !canWriteBinaryPath(path),
                  pending: false,
                },
              },
        );
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [rawUrl, projectId, path, viewerId, viewer.binary, pluginId, sdk, reloadNonce, t]);

  const callbacks = useMemo(() => {
    const alive = () =>
      mounted.current &&
      projectId &&
      sdk.context.getActiveProjectId() === projectId &&
      sdk.ui
        .getFileViewers?.(path)
        .some(
          (item) =>
            item.id === viewerId && item.pluginId === pluginId && item.binary === 'editable',
        ) &&
      latest.current.tabs.getBuffer(path)?.binary?.pluginId === pluginId &&
      latest.current.tabs.getBuffer(path)?.binary?.readOnly === false &&
      (!latest.current.tabs.getBuffer(path)?.binary?.flushOwner ||
        latest.current.tabs.getBuffer(path)?.binary?.flushOwner === session.current);
    return {
      markDirty: () => {
        if (!alive()) return;
        latest.current.tabs.updateBuffer(path, (buf) =>
          buf.binary
            ? {
                ...buf,
                isDirty: true,
                binary: { ...buf.binary, pending: true },
              }
            : buf,
        );
      },
      replaceBinaryDraft: (expected: string, next: string) => {
        if (!alive() || !isBinaryDraft(next)) return false;
        let accepted = false;
        latest.current.tabs.updateBuffer(path, (buf) => {
          if (!buf.binary || buf.binary.draft !== expected) return buf;
          accepted = true;
          return {
            ...buf,
            isDirty: next !== buf.binary.saved,
            binary: {
              ...buf.binary,
              draft: next,
              pending: false,
            },
          };
        });
        return accepted;
      },
      registerFlush: (flush: () => Promise<boolean>) => {
        if (!alive()) return () => {};
        latest.current.tabs.updateBuffer(path, (buf) =>
          buf.binary
            ? { ...buf, binary: { ...buf.binary, flush, flushOwner: session.current } }
            : buf,
        );
        return () =>
          latest.current.tabs.updateBuffer(path, (buf) =>
            buf.binary?.flush === flush
              ? { ...buf, binary: { ...buf.binary, flush: undefined, flushOwner: undefined } }
              : buf,
          );
      },
      save: async () => Boolean(alive() && (await latest.current.saveTab(path, ''))),
    };
  }, [projectId, path, sdk, viewerId, pluginId]);
  if (error)
    return (
      <div role="alert" className="ce-error-box">
        {error}
      </div>
    );
  if (loading || !binary || binary.viewerId !== viewerId)
    return <div role="status">{t('editor.loadingDocument')}</div>;
  return viewer.render({
    projectId,
    filePath: path,
    fileName: basename(path),
    rawUrl,
    mimeType: classifyEditorFile(path).mimeType,
    sizeBytes: buffer.fileSize,
    base64Content: binary.draft,
    ...(binary.readOnly || (binary.flushOwner && binary.flushOwner !== session.current)
      ? {}
      : callbacks),
  }) as ReactNode;
}

export function BinaryViewerTabs({
  projectId,
  sdk,
  tabs,
  activePath,
  activeViewer,
  saveTab,
  reloadNonce,
}: Omit<DocumentProps, 'path' | 'viewer'> & {
  activePath: string;
  activeViewer?: AtelierRegisteredFileViewer;
}) {
  const mounted = useRef(new Map<string, number>());
  const previousNonce = useRef(reloadNonce);
  for (const path of mounted.current.keys())
    if (!tabs.groupsState.buffers[path]) mounted.current.delete(path);
  if (
    activeViewer?.binary &&
    (!mounted.current.has(activePath) || previousNonce.current !== reloadNonce)
  ) {
    mounted.current.set(activePath, reloadNonce);
  }
  previousNonce.current = reloadNonce;
  return Object.entries(tabs.groupsState.buffers).map(([path, buf]) => {
    const active = path === activePath && !!activeViewer?.binary;
    const viewer = active
      ? activeViewer
      : sdk.ui
          .getFileViewers?.(path)
          .find(
            (item) => item.id === buf.binary?.viewerId && item.pluginId === buf.binary?.pluginId,
          );
    if (!viewer?.binary || !mounted.current.has(path)) return null;
    return (
      <div
        key={JSON.stringify([projectId, path, viewer.pluginId, viewer.id])}
        hidden={!active}
        className={active ? 'ce-custom-viewer-shell' : undefined}
      >
        <BinaryViewer
          projectId={projectId}
          sdk={sdk}
          tabs={tabs}
          path={path}
          viewer={viewer}
          saveTab={saveTab}
          reloadNonce={mounted.current.get(path) ?? 0}
        />
      </div>
    );
  });
}
