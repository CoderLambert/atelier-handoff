/**
 * @file 复用 FileVista 渲染聊天附件、交付物、本地下载与 IDE 媒体标签页预览。
 * @implementation 按来源及可选文件 ID/MIME/fileType 构造预览数据，注册全量媒体插件，支持可选失败回调，并在 Markdown 中单独展示结构化元数据。
 * @updated 2026-12-30T08:22:00-08:00
 */
import { useUiTranslation } from '@/i18n';
import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { Button } from '@components/ui/button';
import { Markdown } from '@atelier/markdown';
import { writeClipboardText } from '@/utils/clipboard';
import '@atelier/markdown/style.css';
import { readMarkdownFrontmatter } from '../markdown-frontmatter';
import { MarkdownFloatingToc } from './markdown-floating-toc';
import {
  PluginPreviewRenderer,
  LocaleProvider,
  zhCN,
  enUS,
  type FileInfo,
  type PreviewError,
} from '@lamberl-lee/file-preview';
import '@lamberl-lee/file-preview/styles/index.css';
import './file.css';
import {
  previewRegistry,
  resolveHostLargeFilePolicy,
  toFileInfo,
  type PreviewFile,
} from './file-utils';

export type { PreviewFile } from './file-utils';

function computeFrontmatterLineOffset(fullText: string | undefined, body: string): number {
  if (!fullText || !body) return 0;
  const idx = fullText.indexOf(body);
  if (idx <= 0) return 0;
  let lines = 0;
  for (let i = 0; i < idx; i += 1) {
    if (fullText.charCodeAt(i) === 10) lines += 1;
  }
  return lines;
}

function FrontmatterPreview({
  file,
  frontmatter,
  hideViewModeToggle = false,
  sourceLineMap = false,
  sourceLineOffset = 0,
  onLinkClick,
  resolveImageSrc,
  onError,
}: {
  file: FileInfo;
  frontmatter: NonNullable<ReturnType<typeof readMarkdownFrontmatter>>;
  hideViewModeToggle?: boolean;
  sourceLineMap?: boolean;
  sourceLineOffset?: number;
  onLinkClick?: (url: string) => void;
  resolveImageSrc?: (src: string) => string | undefined;
  onError?: (error: PreviewError) => void;
}) {
  const { t, locale } = useUiTranslation('inspector');
  // oxlint-disable-next-line react/exhaustive-deps -- previewRegistry reads active i18n locale via getTranslator; keep locale to rebuild on language switch
  const registry = useMemo(() => previewRegistry(), [locale]);
  const { body, fields } = frontmatter;
  const [source, setSource] = useState(false);

  return (
    <div className="fv-markdown">
      {!hideViewModeToggle ? (
        <div className="fv-view-mode-bar">
          <div className="fv-view-mode-group" role="group" aria-label={t('preview.fileViews')}>
            <Button
              size="xs"
              variant={source ? 'ghost' : 'secondary'}
              aria-pressed={!source}
              onClick={() => setSource(false)}
            >
              {t('common.preview')}
            </Button>
            <Button
              size="xs"
              variant={source ? 'secondary' : 'ghost'}
              aria-pressed={source}
              onClick={() => setSource(true)}
            >
              {t('common.source')}
            </Button>
          </div>
        </div>
      ) : null}
      {!hideViewModeToggle && source ? (
        <PluginPreviewRenderer
          file={{ ...file, fileType: 'code' }}
          registry={registry}
          onError={onError}
        />
      ) : (
        <div className="fv-markdown__preview">
          {body.trim() ? <MarkdownFloatingToc markdown={body} /> : null}
          <section className="markdown-metadata" aria-label={t('preview.metadata')}>
            <h2>{t('preview.metadata')}</h2>
            <dl>
              {fields.map(({ key, value, structured }, index) => (
                <div key={index}>
                  <dt>{key}</dt>
                  <dd>{structured ? <pre>{value}</pre> : value}</dd>
                </div>
              ))}
            </dl>
          </section>
          {body.trim() ? (
            <Markdown
              text={body}
              locale={locale}
              sourceLineMap={sourceLineMap}
              sourceLineOffset={sourceLineOffset}
              onLinkClick={onLinkClick}
              resolveImageSrc={resolveImageSrc}
              onCopyText={writeClipboardText}
              className="fv-prose"
            />
          ) : (
            t('preview.noBody')
          )}
        </div>
      )}
    </div>
  );
}

function FilePreviewContent(file: PreviewFile) {
  const { t, locale } = useUiTranslation('inspector');
  // oxlint-disable-next-line react/exhaustive-deps -- previewRegistry reads active i18n locale via getTranslator; keep locale to rebuild on language switch
  const registry = useMemo(() => previewRegistry(), [locale]);
  const text = 'text' in file ? file.text : undefined;
  const url = 'url' in file ? file.url : undefined;
  const size = 'size' in file ? file.size : undefined;
  const bytes = 'bytes' in file ? file.bytes : undefined;
  const mimeType = 'mimeType' in file ? file.mimeType : undefined;
  const fileType = 'fileType' in file ? file.fileType : undefined;
  const {
    id,
    name,
    hideViewModeToggle = false,
    sourceLineMap = false,
    onLinkClick,
    resolveImageSrc,
    onError,
  } = file;
  const decodeAsText =
    bytes !== undefined &&
    fileType !== 'xlsx' &&
    fileType !== 'xls' &&
    fileType !== 'docx' &&
    mimeType !== 'text/tab-separated-values' &&
    (mimeType?.startsWith('text/') || mimeType === 'application/json');
  const content = useMemo(
    () => (decodeAsText ? new TextDecoder().decode(bytes) : text),
    [bytes, decodeAsText, text],
  );
  const info = useMemo(() => {
    if (url !== undefined)
      return toFileInfo({ id, name, url, size: size ?? 0, mimeType, fileType });
    if (bytes && mimeType && content === undefined)
      return toFileInfo({ id, name, bytes, mimeType, fileType });
    return toFileInfo({ id, name, text: content ?? '', fileType });
  }, [id, name, url, size, bytes, mimeType, fileType, content]);
  const frontmatter = useMemo(
    () =>
      info.fileType === 'markdown' && content !== undefined
        ? readMarkdownFrontmatter(content)
        : undefined,
    [info.fileType, content],
  );
  if (content === '' || bytes?.byteLength === 0)
    return <p className="p-4">{t('common.emptyFile')}</p>;
  if (frontmatter)
    return (
      <FrontmatterPreview
        key={info.id}
        file={info}
        frontmatter={frontmatter}
        hideViewModeToggle={hideViewModeToggle}
        sourceLineMap={sourceLineMap}
        sourceLineOffset={computeFrontmatterLineOffset(content, frontmatter.body)}
        onLinkClick={onLinkClick}
        resolveImageSrc={resolveImageSrc}
        onError={onError}
      />
    );
  if (info.fileType === 'markdown' && content !== undefined && hideViewModeToggle) {
    return (
      <div className="fv-markdown">
        <div className="fv-markdown__preview">
          <MarkdownFloatingToc markdown={content} />
          <Markdown
            text={content}
            locale={locale}
            sourceLineMap={sourceLineMap}
            onLinkClick={onLinkClick}
            resolveImageSrc={resolveImageSrc}
            onCopyText={writeClipboardText}
            className="fv-prose"
          />
        </div>
      </div>
    );
  }
  return (
    <PluginPreviewRenderer
      key={info.id}
      file={info}
      registry={registry}
      largeFilePolicy={resolveHostLargeFilePolicy(info.fileType)}
      onError={onError}
    />
  );
}

export default function FilePreview(file: PreviewFile) {
  const { t, locale } = useUiTranslation('inspector');
  const messages = useMemo(
    () =>
      locale === 'en'
        ? enUS
        : {
            ...zhCN,
            loadingEbook: t('preview.loadingEbook'),
            noChaptersFound: t('preview.noChapters'),
            ebookLoadFailed: t('preview.ebookLoadFailed'),
            tableOfContents: t('preview.tableOfContents'),
            foundInChapters: t('preview.foundInChapters', { chapters: '{count}' }),
          },
    [t, locale],
  );
  const rootClassName = file.className
    ? `atelier-file-preview ${file.className}`
    : 'atelier-file-preview';
  const dragRef = useRef<{
    canvas: HTMLElement;
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    const canvas = target?.closest('.fv-image__canvas, .fv-svg__canvas');
    if (!(canvas instanceof HTMLElement)) return;
    if (canvas.scrollWidth <= canvas.clientWidth && canvas.scrollHeight <= canvas.clientHeight) {
      return;
    }
    dragRef.current = {
      canvas,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: canvas.scrollLeft,
      scrollTop: canvas.scrollTop,
    };
    canvas.dataset.dragging = 'true';
    canvas.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    state.canvas.scrollLeft = state.scrollLeft - (event.clientX - state.startX);
    state.canvas.scrollTop = state.scrollTop - (event.clientY - state.startY);
  };

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    delete state.canvas.dataset.dragging;
    if (state.canvas.hasPointerCapture?.(event.pointerId)) {
      state.canvas.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
  };

  return (
    <LocaleProvider value={messages}>
      <div
        className={rootClassName}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <FilePreviewContent {...file} />
      </div>
    </LocaleProvider>
  );
}
