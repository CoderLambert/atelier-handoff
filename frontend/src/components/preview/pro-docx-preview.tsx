/**
 * @file 高优先级专业 DOCX 文档预览适配器（基于 mammoth + DOMPurify）。
 * @implementation 使用统一字节源读取 .docx 文件，经 mammoth 转换为语义 HTML 并通过 DOMPurify 严格消毒，提供可折叠目录大纲、缩放阅读、字数统计与超限/失败重试降级。
 * @updated 2026-12-22T20:05:00-08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ListTree, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import {
  getSourceSize,
  PreviewError,
  readSourceAsArrayBuffer,
  type FileInfo,
} from '@lamberl-lee/file-preview';
import { useUiTranslation } from '@/i18n';
import { Button } from '../ui/button';
import {
  clampDocxZoom,
  countDocxWords,
  DOCX_MAX_PREVIEW_BYTES,
  extractDocxOutlineFromNodes,
  type DocxOutlineItem,
} from './pro-docx-utils';

interface ProDocxPreviewProps {
  readonly file: FileInfo;
  readonly reportError?: (error: PreviewError) => void;
}

type DocxPreviewState =
  | { readonly status: 'loading' }
  | {
      readonly status: 'error';
      readonly messageKey: 'preview.docxTooLarge' | 'preview.docxLoadFailed';
    }
  | {
      readonly status: 'ready';
      readonly html: string;
      readonly headings: readonly DocxOutlineItem[];
      readonly wordCount: number;
      readonly warningCount: number;
    };

export default function ProDocxPreview({
  file,
  reportError: reportPreviewError,
}: ProDocxPreviewProps) {
  const { t } = useUiTranslation('inspector');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const reportErrorRef = useRef(reportPreviewError);
  reportErrorRef.current = reportPreviewError;
  const tRef = useRef(t);
  tRef.current = t;

  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<DocxPreviewState>({ status: 'loading' });
  const [zoom, setZoom] = useState(1);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);

  const sourceKind = file.source.kind;
  const sourceUrl = file.source.kind === 'url' ? file.source.url : '';
  const sourceBuffer = file.source.kind === 'arrayBuffer' ? file.source.buffer : null;
  const sourceBlob = file.source.kind === 'blob' ? file.source.blob : null;
  const sourceFile = file.source.kind === 'file' ? file.source.file : null;
  const sourceRef = useRef(file.source);
  sourceRef.current = file.source;

  useEffect(() => {
    const controller = new AbortController();
    let canceled = false;
    setState({ status: 'loading' });
    setActiveHeadingId(null);

    const loadDocx = async () => {
      try {
        const currentSource = sourceRef.current;
        if (
          file.size > DOCX_MAX_PREVIEW_BYTES ||
          (getSourceSize(currentSource) ?? 0) > DOCX_MAX_PREVIEW_BYTES
        ) {
          if (!canceled) {
            setState({ status: 'error', messageKey: 'preview.docxTooLarge' });
            reportErrorRef.current?.(
              new PreviewError('FILE_TOO_LARGE', tRef.current('preview.docxTooLarge'), {
                fileName: file.name,
              }),
            );
          }
          return;
        }

        const buffer = await readSourceAsArrayBuffer(currentSource, {
          signal: controller.signal,
        });
        if (canceled || controller.signal.aborted) return;

        if (buffer.byteLength === 0) {
          setState({
            status: 'ready',
            html: '',
            headings: [],
            wordCount: 0,
            warningCount: 0,
          });
          setOutlineOpen(false);
          return;
        }

        if (buffer.byteLength > DOCX_MAX_PREVIEW_BYTES) {
          setState({ status: 'error', messageKey: 'preview.docxTooLarge' });
          reportErrorRef.current?.(
            new PreviewError('FILE_TOO_LARGE', tRef.current('preview.docxTooLarge'), {
              fileName: file.name,
            }),
          );
          return;
        }

        const [mammothMod, domPurifyMod] = await Promise.all([
          import('mammoth'),
          import('dompurify'),
        ]);
        if (canceled || controller.signal.aborted) return;

        const mammoth = mammothMod.default ?? mammothMod;
        const DOMPurify = domPurifyMod.default ?? domPurifyMod;
        const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
        if (canceled || controller.signal.aborted) return;

        const sanitizedBody = DOMPurify.sanitize(result.value, {
          USE_PROFILES: { html: true },
          FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'textarea'],
          FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
          RETURN_DOM: true,
        });
        const headings = sanitizedBody
          ? extractDocxOutlineFromNodes(sanitizedBody.querySelectorAll('h1, h2, h3'))
          : [];
        const html = sanitizedBody?.innerHTML ?? '';
        const wordCount = countDocxWords(sanitizedBody?.textContent ?? '');
        const warningCount = Array.isArray(result.messages)
          ? result.messages.filter((msg) => msg.type === 'warning').length
          : 0;

        setState({
          status: 'ready',
          html,
          headings,
          wordCount,
          warningCount,
        });
        setOutlineOpen(headings.length > 0);
      } catch (err) {
        if (canceled || controller.signal.aborted) return;
        setState({ status: 'error', messageKey: 'preview.docxLoadFailed' });
        reportErrorRef.current?.(
          new PreviewError('PARSE_FAILED', tRef.current('preview.docxLoadFailed'), {
            fileName: file.name,
            cause: err instanceof Error ? err : undefined,
          }),
        );
      }
    };

    void loadDocx();
    return () => {
      canceled = true;
      controller.abort();
    };
  }, [
    file.id,
    file.name,
    file.size,
    sourceKind,
    sourceUrl,
    sourceBuffer,
    sourceBlob,
    sourceFile,
    attempt,
  ]);

  const scrollToHeading = useCallback((headingId: string) => {
    const stage = stageRef.current;
    if (!stage) return;
    const escaped = headingId.replace(/[^a-zA-Z0-9_-]/gu, '');
    const target = stage.querySelector<HTMLElement>(`#${escaped}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveHeadingId(headingId);
    }
  }, []);

  if (state.status === 'loading') {
    return (
      <div className="atelier-pro-docx">
        <div className="atelier-pro-loading" role="status" aria-live="polite">
          {t('preview.docxLoading')}
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="atelier-pro-docx">
        <div className="atelier-pro-docx__error-wrap">
          <div className="atelier-pro-error" role="alert">
            {t(state.messageKey)}
          </div>
          <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            {t('common.retry')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="atelier-pro-docx">
      <div className="atelier-pro-docx__toolbar">
        <div className="atelier-pro-docx__group">
          {state.headings.length > 0 ? (
            <button
              type="button"
              className="atelier-pro-btn"
              data-active={outlineOpen ? 'true' : undefined}
              aria-pressed={outlineOpen}
              aria-label={t('preview.docxOutline')}
              title={t('preview.docxOutline')}
              onClick={() => setOutlineOpen((open) => !open)}
            >
              <ListTree size={14} aria-hidden="true" />
            </button>
          ) : null}
          <span className="atelier-pro-docx__meta">
            {t('preview.docxWords', { count: state.wordCount })}
          </span>
          {state.warningCount > 0 ? (
            <span className="atelier-pro-docx__meta">
              {t('preview.docxWarnings', { count: state.warningCount })}
            </span>
          ) : null}
        </div>

        <div className="atelier-pro-docx__group">
          <button
            type="button"
            className="atelier-pro-btn"
            aria-label={t('preview.zoomOut')}
            title={t('preview.zoomOut')}
            onClick={() => setZoom((z) => clampDocxZoom(z - 0.1))}
          >
            <ZoomOut size={14} aria-hidden="true" />
          </button>
          <span className="atelier-pro-docx__zoom-readout">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="atelier-pro-btn"
            aria-label={t('preview.zoomIn')}
            title={t('preview.zoomIn')}
            onClick={() => setZoom((z) => clampDocxZoom(z + 0.1))}
          >
            <ZoomIn size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="atelier-pro-btn"
            aria-label={t('preview.resetView')}
            title={t('preview.resetView')}
            onClick={() => setZoom(1)}
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="atelier-pro-docx__body">
        {outlineOpen && state.headings.length > 0 ? (
          <aside className="atelier-pro-docx__sidebar" aria-label={t('preview.docxOutline')}>
            <div className="atelier-pro-docx__sidebar-header">{t('preview.docxOutline')}</div>
            <div className="atelier-pro-docx__sidebar-list">
              {state.headings.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="atelier-pro-docx__outline-item"
                  data-level={item.level}
                  data-active={activeHeadingId === item.id ? 'true' : undefined}
                  title={item.title}
                  onClick={() => scrollToHeading(item.id)}
                >
                  {item.title}
                </button>
              ))}
            </div>
          </aside>
        ) : null}

        <div ref={stageRef} className="atelier-pro-docx__stage">
          {state.html.trim().length === 0 ? (
            <div className="atelier-pro-loading">{t('preview.docxEmpty')}</div>
          ) : (
            <article
              className="atelier-pro-docx__paper"
              style={{ fontSize: `${Math.round(zoom * 100)}%` }}
              // HTML has been sanitized with DOMPurify (forbidding scripts, iframes, event handlers, and inline styles).
              dangerouslySetInnerHTML={{ __html: state.html }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
