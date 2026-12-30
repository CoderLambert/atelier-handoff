/**
 * @file Code Explorer IDE Markdown 左右分屏实时预览容器（左源码 Monaco + 右去抖实时预览）。
 * @implementation 复用宿主 SplitPane 与统一 FilePreview（隐藏双层切换条），180ms 去抖防输入卡顿，超 512 KiB 自动切换为手动刷新保护。
 * @updated 2026-12-30T08:25:00-08:00
 */
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import type { AtelierHostFilePreviewProps, AtelierHostSplitPaneProps } from '@atelier/plugin-sdk';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { PluginMessageKey } from '../i18n';
import { basename } from '../types';
import { MARKDOWN_SPLIT_DEBOUNCE_MS, shouldUseManualMarkdownPreview } from './markdown-split-utils';

export interface MarkdownSplitViewProps {
  readonly projectId: string | null;
  readonly filePath: string;
  readonly content: string;
  readonly reloadNonce: number;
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
  editorNode,
  FilePreview,
  SplitPane,
  t,
}: MarkdownSplitViewProps) {
  const isManualMode = shouldUseManualMarkdownPreview(content);
  const [renderedContent, setRenderedContent] = useState(content);
  const [manualRefreshSeq, setManualRefreshSeq] = useState(0);

  useEffect(() => {
    if (isManualMode) return;
    const timer = setTimeout(() => {
      setRenderedContent(content);
    }, MARKDOWN_SPLIT_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [content, isManualMode]);

  const isPreviewStale = isManualMode && renderedContent !== content;

  const previewPane = (
    <div className="ce-md-split-preview" aria-label={t('editor.viewerMarkdownPreview')}>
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
        <div className="ce-md-split-preview-scroll">
          <FilePreview
            key={`md-split:${projectId ?? 'none'}:${filePath}:${reloadNonce}:${manualRefreshSeq}`}
            id={`md-split:${projectId ?? 'none'}:${filePath}:${reloadNonce}:${manualRefreshSeq}`}
            name={basename(filePath)}
            text={renderedContent}
            fileType="markdown"
            hideViewModeToggle={true}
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
