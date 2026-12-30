/**
 * @file Code Explorer IDE 媒体与 Markdown 预览子组件（图片/音视频/PDF/二进制降级与 Markdown 渲染）。
 * @implementation 从 CodeViewerSurface 抽离的预览宿主组件，统一处理大文件限制、加载错误、源码切换降级以及阅读预览模式下的大纲行号跳转滚动。
 * @updated 2026-12-30T09:54:00-08:00
 */
import { useEffect, useRef, type ComponentType } from 'react';
import type { AtelierHostFilePreviewProps } from '@atelier/plugin-sdk';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { MAX_INLINE_MEDIA_PREVIEW_BYTES, type ClassifiedEditorFile } from '../media-preview-utils';
import { basename, formatBytes } from '../types';
import type { PluginTranslator } from './EditorToolbar';
import { collectSourceLineAnchors, interpolatePreviewScrollTop } from './markdown-scroll-sync';

export interface EditorMediaPreviewProps {
  readonly mode: 'media' | 'markdown';
  readonly projectId: string | null | undefined;
  readonly filePath: string;
  readonly fileMeta: ClassifiedEditorFile;
  readonly fileSize: number;
  readonly content: string;
  readonly error: string;
  readonly isDirty: boolean;
  readonly reloadNonce: number;
  readonly revealLine?: number;
  readonly revealSeq?: number;
  readonly mediaOversized: boolean;
  readonly mediaError: string;
  readonly mediaLoading: boolean;
  readonly rawMediaUrl: string | null;
  readonly dirtyInlineBytes: ArrayBuffer | undefined;
  readonly FilePreview: ComponentType<AtelierHostFilePreviewProps> | undefined;
  readonly onOpenExternal: () => void;
  readonly onSwitchToSource: () => void;
  readonly onRetryMedia: () => void;
  readonly onMediaError: (message: string) => void;
  readonly onMarkdownLinkClick?: (url: string) => void;
  readonly resolveMarkdownImageSrc?: (src: string) => string | undefined;
  readonly t: PluginTranslator;
}

function resolveMarkdownScrollContainer(shell: HTMLElement): HTMLElement {
  const candidates = [
    shell.querySelector<HTMLElement>('.fv-markdown__preview'),
    shell.querySelector<HTMLElement>('.ce-md-reading-host'),
    shell,
  ];
  for (const el of candidates) {
    if (el && el.scrollHeight > el.clientHeight + 1) {
      return el;
    }
  }
  return candidates[0] ?? shell;
}

export function EditorMediaPreview({
  mode,
  projectId,
  filePath,
  fileMeta,
  fileSize,
  content,
  error,
  isDirty,
  reloadNonce,
  revealLine,
  revealSeq,
  mediaOversized,
  mediaError,
  mediaLoading,
  rawMediaUrl,
  dirtyInlineBytes,
  FilePreview,
  onOpenExternal,
  onSwitchToSource,
  onRetryMedia,
  onMediaError,
  onMarkdownLinkClick,
  resolveMarkdownImageSrc,
  t,
}: EditorMediaPreviewProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (mode !== 'markdown') return;
    if (typeof revealLine !== 'number' || revealLine < 1) return;

    const scrollToRevealLine = (): boolean => {
      const shell = shellRef.current;
      if (!shell) return false;
      const scrollContainer = resolveMarkdownScrollContainer(shell);
      const anchors = collectSourceLineAnchors(scrollContainer);
      if (anchors.length === 0) return false;
      const maxScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
      const nextScrollTop = interpolatePreviewScrollTop(revealLine, anchors, maxScrollTop);
      if (nextScrollTop === null) return false;
      scrollContainer.scrollTo({ top: nextScrollTop, behavior: 'smooth' });
      return true;
    };

    if (scrollToRevealLine()) return;
    const rafId = requestAnimationFrame(() => {
      scrollToRevealLine();
    });
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [mode, revealLine, revealSeq, content]);

  if (mode === 'markdown') {
    if (error) {
      return <div className="ce-error-box">{error}</div>;
    }
    if (!FilePreview) {
      return (
        <div className="ce-media-state-wrap">
          <div className="ce-media-state-card" role="status">
            <AlertTriangle size={22} className="ce-media-state-icon" aria-hidden="true" />
            <p className="ce-media-state-desc">{t('editor.mediaUnavailable')}</p>
          </div>
        </div>
      );
    }
    return (
      <div ref={shellRef} className="ce-media-preview-shell">
        <FilePreview
          key={`md:${projectId ?? 'none'}:${filePath}:${reloadNonce}`}
          id={`md:${projectId ?? 'none'}:${filePath}:${reloadNonce}`}
          name={basename(filePath)}
          text={content}
          fileType="markdown"
          sourceLineMap={true}
          hideViewModeToggle={true}
          onLinkClick={onMarkdownLinkClick}
          resolveImageSrc={resolveMarkdownImageSrc}
          className="ce-media-preview-host ce-md-reading-host"
        />
      </div>
    );
  }

  if (mediaOversized) {
    return (
      <div className="ce-media-state-wrap">
        <div className="ce-media-state-card" role="alert">
          <AlertTriangle size={22} className="ce-media-state-icon" aria-hidden="true" />
          <h3 className="ce-media-state-title">{basename(filePath)}</h3>
          <p className="ce-media-state-desc">
            {t('editor.mediaOversized', {
              size: fileSize === 0 && mediaLoading ? '—' : formatBytes(fileSize),
              limit: formatBytes(MAX_INLINE_MEDIA_PREVIEW_BYTES),
            })}
          </p>
          <div className="ce-media-state-actions">
            <button type="button" className="ce-btn" onClick={onOpenExternal}>
              {t('editor.mediaOpenExternal')}
            </button>
            {fileMeta.supportsSourceToggle && (
              <button type="button" className="ce-btn" onClick={onSwitchToSource}>
                {t('editor.mediaOpenSource')}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (mediaError) {
    return (
      <div className="ce-media-state-wrap">
        <div className="ce-media-state-card" role="alert">
          <AlertCircle size={22} className="ce-media-state-icon" aria-hidden="true" />
          <h3 className="ce-media-state-title">{t('editor.mediaLoadFailed')}</h3>
          <p className="ce-media-state-desc">{mediaError}</p>
          <div className="ce-media-state-actions">
            <button type="button" className="ce-btn ce-btn-primary" onClick={onRetryMedia}>
              {t('editor.mediaRetry')}
            </button>
            {fileMeta.supportsSourceToggle && (
              <button type="button" className="ce-btn" onClick={onSwitchToSource}>
                {t('editor.mediaOpenSource')}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (fileMeta.kind === 'binary') {
    return (
      <div className="ce-media-state-wrap">
        <div className="ce-media-state-card" role="status">
          <AlertTriangle size={22} className="ce-media-state-icon" aria-hidden="true" />
          <h3 className="ce-media-state-title">{t('editor.binaryUnsupportedTitle')}</h3>
          <p className="ce-media-state-desc">
            {t('editor.binaryUnsupportedDesc', {
              type: fileMeta.label,
              size: fileSize === 0 && mediaLoading ? '—' : formatBytes(fileSize),
            })}
          </p>
          <div className="ce-media-state-actions">
            {rawMediaUrl ? (
              <a href={rawMediaUrl} download={basename(filePath)} className="ce-btn ce-btn-primary">
                {t('editor.binaryDownload')}
              </a>
            ) : null}
            <button type="button" className="ce-btn" onClick={onOpenExternal}>
              {t('editor.mediaOpenExternal')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!FilePreview) {
    return (
      <div className="ce-media-state-wrap">
        <div className="ce-media-state-card" role="status">
          <AlertTriangle size={22} className="ce-media-state-icon" aria-hidden="true" />
          <p className="ce-media-state-desc">{t('editor.mediaUnavailable')}</p>
          <div className="ce-media-state-actions">
            <button type="button" className="ce-btn" onClick={onOpenExternal}>
              {t('editor.mediaOpenExternal')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mediaLoading) {
    return (
      <div className="ce-media-state-wrap">
        <div className="ce-media-state-card" role="status">
          <p className="ce-media-state-desc">{t('editor.mediaLoading')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="ce-media-preview-shell">
      <FilePreview
        key={`${projectId ?? 'none'}:${filePath}:${reloadNonce}:${isDirty ? 'dirty' : 'clean'}`}
        id={`${projectId ?? 'none'}:${filePath}:${reloadNonce}`}
        name={basename(filePath)}
        {...(dirtyInlineBytes ? { bytes: dirtyInlineBytes } : { url: rawMediaUrl ?? undefined })}
        size={fileSize}
        mimeType={fileMeta.mimeType}
        fileType={fileMeta.previewFileType}
        className="ce-media-preview-host"
        onError={(previewErr) => {
          onMediaError(previewErr.message || t('editor.mediaLoadFailed'));
        }}
      />
    </div>
  );
}
