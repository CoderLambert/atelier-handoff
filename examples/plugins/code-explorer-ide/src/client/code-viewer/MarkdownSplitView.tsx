/**
 * @file Code Explorer IDE Markdown 左右分屏实时预览容器（左源码 Monaco + 右去抖实时预览与双向滚动同步）。
 * @implementation 复用宿主 SplitPane 与统一 FilePreview（启用 sourceLineMap 源行号锚点并隐藏双层切换条），180ms 去抖防输入卡顿，超 512 KiB 自动切换为手动刷新保护，双向滚动通过 120ms 来源锁抑制回声震荡。
 * @updated 2026-12-30T08:26:00-08:00
 */
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type { AtelierHostFilePreviewProps, AtelierHostSplitPaneProps } from '@atelier/plugin-sdk';
import { AlertTriangle, Link2, Link2Off, RefreshCw } from 'lucide-react';
import type { PluginMessageKey } from '../i18n';
import { basename } from '../types';
import {
  collectSourceLineAnchors,
  interpolateEditorTopLine,
  interpolatePreviewScrollTop,
  SCROLL_SYNC_LOCK_MS,
  shouldIgnoreScrollEcho,
  type ScrollSyncLock,
} from './markdown-scroll-sync';
import { MARKDOWN_SPLIT_DEBOUNCE_MS, shouldUseManualMarkdownPreview } from './markdown-split-utils';

export interface MarkdownSplitViewProps {
  readonly projectId: string | null;
  readonly filePath: string;
  readonly content: string;
  readonly reloadNonce: number;
  readonly editorTopLine?: number;
  readonly onPreviewScrollLine?: (line: number) => void;
  readonly onMarkdownLinkClick?: (url: string) => void;
  readonly resolveMarkdownImageSrc?: (src: string) => string | undefined;
  readonly editorNode: ReactNode;
  readonly FilePreview: ComponentType<AtelierHostFilePreviewProps> | undefined;
  readonly SplitPane: ComponentType<AtelierHostSplitPaneProps> | undefined;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function MarkdownSplitView({
  projectId,
  filePath,
  content,
  reloadNonce,
  editorTopLine,
  onPreviewScrollLine,
  onMarkdownLinkClick,
  resolveMarkdownImageSrc,
  editorNode,
  FilePreview,
  SplitPane,
  t,
}: MarkdownSplitViewProps) {
  const isManualMode = shouldUseManualMarkdownPreview(content);
  const [renderedContent, setRenderedContent] = useState(content);
  const [manualRefreshSeq, setManualRefreshSeq] = useState(0);
  const [scrollSyncEnabled, setScrollSyncEnabled] = useState(true);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const syncLockRef = useRef<ScrollSyncLock | null>(null);

  useEffect(() => {
    if (isManualMode) return;
    const timer = setTimeout(() => {
      setRenderedContent(content);
    }, MARKDOWN_SPLIT_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [content, isManualMode]);

  useEffect(() => {
    if (!scrollSyncEnabled) return;
    if (typeof editorTopLine !== 'number' || editorTopLine < 1) return;
    const container = previewScrollRef.current;
    if (!container) return;
    const now = Date.now();
    if (shouldIgnoreScrollEcho(syncLockRef.current, 'editor', now)) return;
    const anchors = collectSourceLineAnchors(container);
    const maxScrollTop = container.scrollHeight - container.clientHeight;
    const nextScrollTop = interpolatePreviewScrollTop(editorTopLine, anchors, maxScrollTop);
    if (nextScrollTop === null) return;
    if (Math.abs(container.scrollTop - nextScrollTop) < 2) return;
    syncLockRef.current = { source: 'editor', until: now + SCROLL_SYNC_LOCK_MS };
    container.scrollTop = nextScrollTop;
  }, [editorTopLine, renderedContent, scrollSyncEnabled]);

  const handlePreviewScroll = () => {
    if (!scrollSyncEnabled || !onPreviewScrollLine) return;
    const container = previewScrollRef.current;
    if (!container) return;
    const now = Date.now();
    if (shouldIgnoreScrollEcho(syncLockRef.current, 'preview', now)) return;
    const anchors = collectSourceLineAnchors(container);
    const totalLines = renderedContent.split(/\r?\n/u).length;
    const nextLine = interpolateEditorTopLine(container.scrollTop, anchors, totalLines);
    if (nextLine === null) return;
    syncLockRef.current = { source: 'preview', until: now + SCROLL_SYNC_LOCK_MS };
    onPreviewScrollLine(nextLine);
  };

  const isPreviewStale = isManualMode && renderedContent !== content;

  const previewPane = (
    <div className="ce-md-split-preview" aria-label={t('editor.viewerMarkdownPreview')}>
      <div className="ce-md-split-header">
        <button
          type="button"
          className="ce-md-sync-btn"
          aria-pressed={scrollSyncEnabled}
          aria-label={t(
            scrollSyncEnabled ? 'editor.markdownScrollSyncOn' : 'editor.markdownScrollSyncOff',
          )}
          onClick={() => setScrollSyncEnabled((prev) => !prev)}
        >
          {scrollSyncEnabled ? (
            <Link2 size={12} aria-hidden="true" />
          ) : (
            <Link2Off size={12} aria-hidden="true" />
          )}
          <span>{t('editor.markdownScrollSync')}</span>
        </button>
      </div>
      {isManualMode ? (
        <div className="ce-md-split-large-banner" role="status">
          <span className="ce-md-split-large-text">
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{t('editor.markdownLargeManualHint')}</span>
          </span>
          <button
            type="button"
            className="ce-btn"
            disabled={!isPreviewStale}
            onClick={() => {
              setRenderedContent(content);
              setManualRefreshSeq((n) => n + 1);
            }}
          >
            <RefreshCw size={12} aria-hidden="true" />
            <span>{t('editor.markdownRefreshPreview')}</span>
          </button>
        </div>
      ) : null}
      {FilePreview ? (
        <div
          ref={previewScrollRef}
          className="ce-md-split-preview-scroll"
          onScroll={handlePreviewScroll}
        >
          <FilePreview
            key={`md-split:${projectId ?? 'none'}:${filePath}:${reloadNonce}:${manualRefreshSeq}`}
            id={`md-split:${projectId ?? 'none'}:${filePath}:${reloadNonce}:${manualRefreshSeq}`}
            name={basename(filePath)}
            text={renderedContent}
            fileType="markdown"
            hideViewModeToggle={true}
            sourceLineMap={true}
            onLinkClick={onMarkdownLinkClick}
            resolveImageSrc={resolveMarkdownImageSrc}
            className="ce-media-preview-host ce-md-reading-host"
          />
        </div>
      ) : (
        <div className="ce-media-state-wrap">
          <div className="ce-media-state-card" role="status">
            <AlertTriangle size={22} className="ce-media-state-icon" aria-hidden="true" />
            <p className="ce-media-state-desc">{t('editor.mediaUnavailable')}</p>
          </div>
        </div>
      )}
    </div>
  );

  if (SplitPane) {
    return (
      <div className="ce-md-split-shell">
        <SplitPane
          orientation="horizontal"
          className="ce-md-split-pane"
          panes={[
            {
              id: 'md-source',
              defaultSize: 50,
              minSize: 25,
              content: <div className="ce-md-split-editor">{editorNode}</div>,
            },
            {
              id: 'md-preview',
              defaultSize: 50,
              minSize: 25,
              content: previewPane,
            },
          ]}
        />
      </div>
    );
  }

  return (
    <div className="ce-md-split-shell ce-md-split-fallback">
      <div className="ce-md-split-editor">{editorNode}</div>
      {previewPane}
    </div>
  );
}
