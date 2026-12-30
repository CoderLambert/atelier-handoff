/**
 * @file Code Explorer IDE 查看器选择与媒体预览 URL 解析 Hook。
 * @implementation 订阅宿主文件查看器注册表，维护标签页级查看器覆盖、Open With 菜单关闭监听与原始文件 URL。
 * @updated 2026-12-30T08:25:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import {
  buildRawProjectFileUrl,
  classifyEditorFile,
  extractFileExtension,
  resolveActiveViewerId,
  resolveAvailableViewers,
  type EditorViewerOption,
} from '../media-preview-utils';
import { resolveMarkdownToggleTarget } from './markdown-split-utils';

export interface UseEditorViewerStateOptions {
  readonly sdk: AtelierHostSDK;
  readonly projectId: string | null;
  readonly filePath: string;
  readonly reloadNonce: number;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function useEditorViewerState({
  sdk,
  projectId,
  filePath,
  reloadNonce,
  t,
}: UseEditorViewerStateOptions) {
  const [tabViewerOverrides, setTabViewerOverrides] = useState<Readonly<Record<string, string>>>(
    {},
  );
  const [viewerRegistrySeq, setViewerRegistrySeq] = useState(0);
  const [openWithOpen, setOpenWithOpen] = useState(false);
  const openWithRef = useRef<HTMLDivElement | null>(null);
  const openWithTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const unsub = sdk.ui.subscribeFileViewers?.(() => {
      setViewerRegistrySeq((n) => n + 1);
    });
    return () => {
      unsub?.();
    };
  }, [sdk]);

  useEffect(() => {
    if (!openWithOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (openWithRef.current && !openWithRef.current.contains(event.target as Node)) {
        setOpenWithOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenWithOpen(false);
        openWithTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openWithOpen]);

  const fileMeta = useMemo(() => classifyEditorFile(filePath), [filePath]);
  const fileExt = useMemo(() => extractFileExtension(filePath), [filePath]);
  const customViewers = useMemo(() => {
    void viewerRegistrySeq;
    return filePath ? (sdk.ui.getFileViewers?.(filePath) ?? []) : [];
  }, [filePath, sdk, viewerRegistrySeq]);
  const availableViewers = useMemo(
    () => resolveAvailableViewers(filePath, customViewers),
    [filePath, customViewers],
  );
  const preferredViewerId = useMemo(() => {
    void viewerRegistrySeq;
    return fileExt ? (sdk.ui.getPreferredFileViewer?.(fileExt) ?? null) : null;
  }, [fileExt, sdk, viewerRegistrySeq]);
  const activeViewerId = useMemo(
    () =>
      resolveActiveViewerId({
        availableViewers,
        tabOverrideId: filePath ? tabViewerOverrides[filePath] : null,
        preferredViewerId,
      }),
    [availableViewers, filePath, tabViewerOverrides, preferredViewerId],
  );
  const activeViewer: EditorViewerOption | undefined = useMemo(
    () => availableViewers.find((viewer) => viewer.id === activeViewerId) ?? availableViewers[0],
    [availableViewers, activeViewerId],
  );
  const isMediaPreviewActive = activeViewer?.kind === 'media';
  const isMarkdownPreviewActive = activeViewer?.kind === 'markdown';
  const isMarkdownSplitActive = activeViewer?.kind === 'markdown-split';
  const isCustomViewerActive = activeViewer?.kind === 'custom';
  const isCodeEditorActive =
    !activeViewer || activeViewer.kind === 'code' || activeViewer.kind === 'markdown-split';

  const selectViewerForActiveTab = useCallback(
    (viewerId: string) => {
      if (!filePath) return;
      setTabViewerOverrides((prev) => ({ ...prev, [filePath]: viewerId }));
      setOpenWithOpen(false);
    },
    [filePath],
  );

  const getViewerDisplayLabel = useCallback(
    (viewer: EditorViewerOption): string => {
      if (viewer.kind === 'media') return t('editor.viewerMediaPreview');
      if (viewer.kind === 'markdown') return t('editor.viewerMarkdownPreview');
      if (viewer.kind === 'markdown-split') return t('editor.viewerMarkdownSplit');
      if (viewer.kind === 'code') return t('editor.viewerCodeEditor');
      return viewer.customLabel || viewer.id;
    },
    [t],
  );

  const rawMediaUrl = useMemo(() => {
    if (!filePath || (!isMediaPreviewActive && !isCustomViewerActive)) return null;
    const fromSdk = sdk.workbench?.files?.getRawUrl?.({
      path: filePath,
      projectId,
      ...(reloadNonce > 0 ? { cacheBust: reloadNonce } : {}),
    });
    if (fromSdk !== undefined) return fromSdk;
    return buildRawProjectFileUrl(projectId, filePath, reloadNonce);
  }, [filePath, isMediaPreviewActive, isCustomViewerActive, projectId, reloadNonce, sdk]);

  useEffect(() => {
    if (!fileMeta.isMarkdown || !filePath) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod || event.key.toLowerCase() !== 'v') return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target) {
        const isEditable =
          target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
        if (isEditable && !target.closest('.monaco-editor')) return;
      }
      if (event.shiftKey && !event.altKey) {
        event.preventDefault();
        selectViewerForActiveTab(resolveMarkdownToggleTarget(activeViewerId, 'preview'));
      } else if (event.altKey && !event.shiftKey) {
        event.preventDefault();
        selectViewerForActiveTab(resolveMarkdownToggleTarget(activeViewerId, 'split'));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeViewerId, fileMeta.isMarkdown, filePath, selectViewerForActiveTab]);

  const resetTabViewerOverrides = useCallback(() => {
    setTabViewerOverrides({});
  }, []);

  return {
    fileMeta,
    fileExt,
    availableViewers,
    preferredViewerId,
    activeViewerId,
    activeViewer,
    isMediaPreviewActive,
    isMarkdownPreviewActive,
    isMarkdownSplitActive,
    isCustomViewerActive,
    isCodeEditorActive,
    openWithOpen,
    setOpenWithOpen,
    openWithRef,
    openWithTriggerRef,
    rawMediaUrl,
    selectViewerForActiveTab,
    getViewerDisplayLabel,
    resetTabViewerOverrides,
  };
}
