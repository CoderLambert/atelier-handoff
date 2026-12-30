/**
 * @file 高优先级只读压缩包浏览器预览适配器（.zip / .tar.gz / .tgz / .tar）。
 * @implementation 通过服务端 `/api/projects/:projectId/files/archive` 按需拉取压缩包目录树并流式预览单个条目（Markdown、代码/文本、图片/SVG、PDF、DOCX、表格或下载卡片），无需将整个压缩包下载到浏览器内存。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Markdown } from '@atelier/markdown';
import { PreviewError, type FileInfo, type FileType } from '@lamberl-lee/file-preview';
import { docxPlugin } from '@lamberl-lee/file-preview/plugins/docx';
import { useUiTranslation } from '@/i18n';
import { fetchArchiveListingResponse } from '@/use-query/preview/use-fetch-archive-list';
import { fetchArchiveEntryResponse } from '@/use-query/preview/use-fetch-archive-entry';
import { Button } from '../ui/button';
import './pro-archive-pptx.css';
import { Input } from '../ui/input';
import {
  ARCHIVE_INLINE_TEXT_MAX_BYTES,
  buildArchiveTree,
  classifyArchiveEntryPreviewKind,
  deriveProjectArchiveEntryUrl,
  deriveProjectArchiveListUrl,
  extractHttpErrorMessage,
  filterArchiveEntries,
  formatArchiveSize,
  type ArchiveEntryItem,
  type ArchiveEntryPreviewKind,
  type ArchiveListingResponse,
  type ArchiveTreeNode,
} from './pro-archive-utils';
import { AppTooltip } from '@components/ui/tooltip';
const LazyProImagePreview = lazy(() => import('./pro-image-preview'));
const LazyProPdfPreview = lazy(() => import('./pro-pdf-preview'));
const LazyProDocxPreview = lazy(() => docxPlugin.load());
const LazySpreadsheetPreview = lazy(() => import('./spreadsheet'));

interface ProArchivePreviewProps {
  readonly file: FileInfo;
  readonly reportError?: (error: PreviewError) => void;
}

type ArchiveLoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'unsupported' }
  | { readonly status: 'error'; readonly detail?: string }
  | { readonly status: 'ready'; readonly listing: ArchiveListingResponse };

type EntryTextState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'too-large' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly content: string };

function isMacOsMetadataEntry(path: string): boolean {
  return (
    path.startsWith('__MACOSX/') || /(^|\/)\._[^/]+$/u.test(path) || /(^|\/)\.DS_Store$/u.test(path)
  );
}

function pickInitialEntry(entries: readonly ArchiveEntryItem[]): ArchiveEntryItem | null {
  const allFiles = entries.filter((entry) => !entry.isDirectory);
  if (allFiles.length === 0) return null;
  const nonMeta = allFiles.filter((entry) => !isMacOsMetadataEntry(entry.path));
  const files = nonMeta.length > 0 ? nonMeta : allFiles;
  const readme = files.find((entry) => /(^|\/)readme(\.[a-z0-9]+)?$/iu.test(entry.path));
  if (readme) return readme;
  const markdown = files.find(
    (entry) => classifyArchiveEntryPreviewKind(entry.path) === 'markdown',
  );
  if (markdown) return markdown;
  const previewable = files.find(
    (entry) => classifyArchiveEntryPreviewKind(entry.path) !== 'binary',
  );
  return previewable ?? files[0] ?? null;
}

function buildInitialExpandedDirs(nodes: readonly ArchiveTreeNode[]): Set<string> {
  const expanded = new Set<string>();
  for (const node of nodes) {
    if (node.kind === 'dir') {
      expanded.add(node.path);
    }
  }
  return expanded;
}

function renderEntryIcon(path: string) {
  const kind = classifyArchiveEntryPreviewKind(path);
  if (kind === 'image' || kind === 'svg') return <FileImage className="size-3.5 shrink-0" />;
  if (kind === 'xlsx') return <FileSpreadsheet className="size-3.5 shrink-0" />;
  if (kind === 'text') return <FileCode2 className="size-3.5 shrink-0" />;
  return <FileText className="size-3.5 shrink-0" />;
}

function toSyntheticEntryFileInfo(
  entry: ArchiveEntryItem,
  entryUrl: string,
  kind: ArchiveEntryPreviewKind,
): FileInfo {
  const fileType: FileType =
    kind === 'svg'
      ? 'svg'
      : kind === 'image'
        ? 'image'
        : kind === 'pdf'
          ? 'pdf'
          : kind === 'docx'
            ? 'docx'
            : kind === 'xlsx'
              ? 'xlsx'
              : kind === 'markdown'
                ? 'markdown'
                : 'text';
  const mimeType =
    kind === 'pdf'
      ? 'application/pdf'
      : kind === 'svg'
        ? 'image/svg+xml'
        : kind === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : kind === 'xlsx'
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'application/octet-stream';
  return {
    id: entryUrl,
    name: entry.name,
    size: entry.size,
    type: mimeType,
    fileType,
    source: { kind: 'url', url: entryUrl, name: entry.name },
  };
}

export default function ProArchivePreview({
  file,
  reportError: reportPreviewError,
}: ProArchivePreviewProps) {
  const { t, locale } = useUiTranslation('inspector');
  const reportErrorRef = useRef(reportPreviewError);
  reportErrorRef.current = reportPreviewError;
  const tRef = useRef(t);
  tRef.current = t;
  const rawUrl = file.source.kind === 'url' ? file.source.url : '';
  const listUrl = useMemo(() => deriveProjectArchiveListUrl(rawUrl), [rawUrl]);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ArchiveLoadState>({ status: 'loading' });
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [textState, setTextState] = useState<EntryTextState>({ status: 'idle' });

  useEffect(() => {
    if (!listUrl) {
      setState({ status: 'unsupported' });
      return;
    }
    const controller = new AbortController();
    let canceled = false;
    setState({ status: 'loading' });
    setSearchQuery('');
    setSelectedPath(null);
    setTextState({ status: 'idle' });
    const loadListing = async () => {
      try {
        const response = await fetchArchiveListingResponse(listUrl, controller.signal);
        if (!response.ok) {
          throw new Error(await extractHttpErrorMessage(response));
        }
        const listing = (await response.json()) as ArchiveListingResponse;
        if (canceled || controller.signal.aborted) return;
        const tree = buildArchiveTree(listing.entries);
        const initial = pickInitialEntry(listing.entries);
        setExpandedDirs(buildInitialExpandedDirs(tree));
        setSelectedPath(initial?.path ?? null);
        setState({ status: 'ready', listing });
      } catch (err) {
        if (canceled || controller.signal.aborted) return;
        const detail = err instanceof Error ? err.message : undefined;
        setState({ status: 'error', ...(detail ? { detail } : {}) });
        reportErrorRef.current?.(
          new PreviewError('PARSE_FAILED', tRef.current('preview.archiveLoadFailed'), {
            fileName: file.name,
            cause: err,
          }),
        );
      }
    };

    void loadListing();
    return () => {
      canceled = true;
      controller.abort();
    };
  }, [listUrl, file.name, attempt]);
  const entryMap = useMemo(() => {
    const map = new Map<string, ArchiveEntryItem>();
    if (state.status === 'ready') {
      for (const entry of state.listing.entries) {
        map.set(entry.path, entry);
      }
    }
    return map;
  }, [state]);

  const filteredEntries = useMemo(() => {
    if (state.status !== 'ready') return [];
    return filterArchiveEntries(state.listing.entries, searchQuery);
  }, [state, searchQuery]);

  const treeNodes = useMemo(() => buildArchiveTree(filteredEntries), [filteredEntries]);

  const selectedEntry = selectedPath ? (entryMap.get(selectedPath) ?? null) : null;
  const selectedKind = selectedEntry ? classifyArchiveEntryPreviewKind(selectedEntry.path) : null;
  const selectedEntryUrl =
    selectedEntry && rawUrl ? deriveProjectArchiveEntryUrl(rawUrl, selectedEntry.path) : null;

  useEffect(() => {
    if (
      !selectedEntry ||
      !selectedEntryUrl ||
      (selectedKind !== 'markdown' && selectedKind !== 'text')
    ) {
      setTextState({ status: 'idle' });
      return;
    }
    if (selectedEntry.size > ARCHIVE_INLINE_TEXT_MAX_BYTES) {
      setTextState({ status: 'too-large' });
      return;
    }
    const controller = new AbortController();
    let canceled = false;
    setTextState({ status: 'loading' });

    const loadText = async () => {
      try {
        const response = await fetchArchiveEntryResponse(selectedEntryUrl, controller.signal);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const content = await response.text();
        if (!canceled && !controller.signal.aborted) {
          setTextState({ status: 'ready', content });
        }
      } catch {
        if (!canceled && !controller.signal.aborted) {
          setTextState({ status: 'error' });
        }
      }
    };

    void loadText();
    return () => {
      canceled = true;
      controller.abort();
    };
  }, [selectedEntry, selectedEntryUrl, selectedKind]);

  const toggleDir = useCallback((dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  }, []);

  const renderTreeNodes = (nodes: readonly ArchiveTreeNode[], depth: number) =>
    nodes.map((node) => {
      const isExpanded = searchQuery.trim().length > 0 || expandedDirs.has(node.path);
      const isSelected = node.kind === 'file' && node.path === selectedPath;
      return (
        <div key={node.path}>
          <AppTooltip content={node.path}>
            <button
              type="button"
              className={
                isSelected
                  ? 'atelier-pro-archive__tree-item atelier-pro-archive__tree-item--active'
                  : 'atelier-pro-archive__tree-item'
              }
              style={{ paddingLeft: `${10 + depth * 14}px` }}
              onClick={() => {
                if (node.kind === 'dir') {
                  toggleDir(node.path);
                } else {
                  setSelectedPath(node.path);
                }
              }}
            >
              {node.kind === 'dir' ? (
                <>
                  {isExpanded ? (
                    <ChevronDown className="size-3.5 shrink-0 opacity-70" />
                  ) : (
                    <ChevronRight className="size-3.5 shrink-0 opacity-70" />
                  )}
                  {isExpanded ? (
                    <FolderOpen className="size-3.5 shrink-0 opacity-80" />
                  ) : (
                    <Folder className="size-3.5 shrink-0 opacity-80" />
                  )}
                </>
              ) : (
                <>
                  <span className="inline-block w-3.5 shrink-0" aria-hidden="true" />
                  {renderEntryIcon(node.path)}
                </>
              )}
              <span className="atelier-pro-archive__tree-name">{node.name}</span>
              {node.kind === 'file' ? (
                <span className="atelier-pro-archive__tree-size">
                  {formatArchiveSize(node.size)}
                </span>
              ) : null}
            </button>
          </AppTooltip>
          {node.kind === 'dir' && isExpanded && node.children.length > 0 ? (
            <div>{renderTreeNodes(node.children, depth + 1)}</div>
          ) : null}
        </div>
      );
    });

  if (state.status === 'loading') {
    return (
      <div className="atelier-pro-archive">
        <div className="atelier-pro-archive__empty">{t('preview.archiveLoading')}</div>
      </div>
    );
  }

  if (state.status === 'unsupported') {
    return (
      <div className="atelier-pro-archive">
        <div className="atelier-pro-archive__empty">
          <FileArchive className="size-8 opacity-60" />
          <p>{t('preview.archiveUnsupportedSource')}</p>
          {rawUrl ? (
            <a href={rawUrl} download={file.name} className="atelier-pro-archive__download-link">
              <Download className="size-3.5" />
              <span>{t('preview.archiveDownload')}</span>
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="atelier-pro-archive">
        <div className="atelier-pro-archive__empty">
          <p>{t('preview.archiveLoadFailed')}</p>
          {state.detail ? <p className="text-xs opacity-70">{state.detail}</p> : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setAttempt((n) => n + 1)}
          >
            <RotateCcw className="size-3.5" />
            <span>{t('common.retry')}</span>
          </Button>
        </div>
      </div>
    );
  }

  const { listing } = state;

  return (
    <div className="atelier-pro-archive">
      <div className="atelier-pro-archive__toolbar">
        <div className="atelier-pro-archive__meta">
          <FileArchive className="size-4 shrink-0" />
          <span className="atelier-pro-archive__badge">{listing.format.toUpperCase()}</span>
          <span>{t('preview.archiveEntriesCount', { count: listing.entryCount })}</span>
          <span className="opacity-70">{formatArchiveSize(listing.totalSize)}</span>
          {listing.truncated ? (
            <span className="atelier-pro-archive__badge">{t('preview.archiveTruncated')}</span>
          ) : null}
        </div>
        {rawUrl ? (
          <a href={rawUrl} download={file.name} className="atelier-pro-archive__download-link">
            <Download className="size-3.5" />
            <span>{t('preview.archiveDownload')}</span>
          </a>
        ) : null}
      </div>

      <div className="atelier-pro-archive__body">
        <aside className="atelier-pro-archive__sidebar" aria-label={t('preview.archiveTreeLabel')}>
          <div className="atelier-pro-archive__search-wrap">
            <Search className="size-3.5 shrink-0 opacity-60" />
            <Input
              type="search"
              className="atelier-pro-archive__search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t('preview.archiveSearchPlaceholder')}
              aria-label={t('preview.archiveSearchPlaceholder')}
            />
          </div>
          <div className="atelier-pro-archive__tree">
            {treeNodes.length === 0 ? (
              <div className="atelier-pro-archive__tree-empty">{t('preview.archiveNoMatches')}</div>
            ) : (
              renderTreeNodes(treeNodes, 0)
            )}
          </div>
        </aside>

        <section className="atelier-pro-archive__viewer">
          {!selectedEntry || !selectedEntryUrl || !selectedKind ? (
            <div className="atelier-pro-archive__empty">{t('preview.archiveSelectEntry')}</div>
          ) : (
            <>
              <div className="atelier-pro-archive__entry-header">
                <AppTooltip content={selectedEntry.path}>
                  <div className="atelier-pro-archive__entry-path">{selectedEntry.path}</div>
                </AppTooltip>
                <div className="atelier-pro-archive__entry-actions">
                  <span className="text-xs opacity-70">
                    {formatArchiveSize(selectedEntry.size)}
                  </span>
                  <a
                    href={selectedEntryUrl}
                    download={selectedEntry.name}
                    className="atelier-pro-archive__download-link"
                  >
                    <Download className="size-3.5" />
                    <span>{t('preview.archiveDownloadEntry')}</span>
                  </a>
                </div>
              </div>

              <div className="atelier-pro-archive__entry-stage">
                {selectedKind === 'markdown' ? (
                  textState.status === 'loading' ? (
                    <div className="atelier-pro-archive__empty">
                      {t('preview.archiveEntryLoading')}
                    </div>
                  ) : textState.status === 'too-large' ? (
                    <div className="atelier-pro-archive__empty">
                      {t('preview.archiveEntryTooLarge')}
                    </div>
                  ) : textState.status === 'error' ? (
                    <div className="atelier-pro-archive__empty">
                      {t('preview.archiveEntryLoadFailed')}
                    </div>
                  ) : textState.status === 'ready' ? (
                    <div className="atelier-pro-archive__markdown">
                      <Markdown text={textState.content} locale={locale} />
                    </div>
                  ) : null
                ) : selectedKind === 'text' ? (
                  textState.status === 'loading' ? (
                    <div className="atelier-pro-archive__empty">
                      {t('preview.archiveEntryLoading')}
                    </div>
                  ) : textState.status === 'too-large' ? (
                    <div className="atelier-pro-archive__empty">
                      {t('preview.archiveEntryTooLarge')}
                    </div>
                  ) : textState.status === 'error' ? (
                    <div className="atelier-pro-archive__empty">
                      {t('preview.archiveEntryLoadFailed')}
                    </div>
                  ) : textState.status === 'ready' ? (
                    <pre className="atelier-pro-archive__code">{textState.content}</pre>
                  ) : null
                ) : selectedKind === 'image' || selectedKind === 'svg' ? (
                  <Suspense
                    fallback={
                      <div className="atelier-pro-archive__empty">
                        {t('preview.archiveEntryLoading')}
                      </div>
                    }
                  >
                    <LazyProImagePreview
                      key={selectedEntryUrl}
                      file={toSyntheticEntryFileInfo(selectedEntry, selectedEntryUrl, selectedKind)}
                    />
                  </Suspense>
                ) : selectedKind === 'pdf' ? (
                  <Suspense
                    fallback={
                      <div className="atelier-pro-archive__empty">
                        {t('preview.archiveEntryLoading')}
                      </div>
                    }
                  >
                    <LazyProPdfPreview
                      key={selectedEntryUrl}
                      file={toSyntheticEntryFileInfo(selectedEntry, selectedEntryUrl, selectedKind)}
                    />
                  </Suspense>
                ) : selectedKind === 'docx' ? (
                  <Suspense
                    fallback={
                      <div className="atelier-pro-archive__empty">
                        {t('preview.archiveEntryLoading')}
                      </div>
                    }
                  >
                    <LazyProDocxPreview
                      key={selectedEntryUrl}
                      file={toSyntheticEntryFileInfo(selectedEntry, selectedEntryUrl, selectedKind)}
                    />
                  </Suspense>
                ) : selectedKind === 'xlsx' ? (
                  <Suspense
                    fallback={
                      <div className="atelier-pro-archive__empty">
                        {t('preview.archiveEntryLoading')}
                      </div>
                    }
                  >
                    <LazySpreadsheetPreview
                      key={selectedEntryUrl}
                      file={toSyntheticEntryFileInfo(selectedEntry, selectedEntryUrl, selectedKind)}
                    />
                  </Suspense>
                ) : (
                  <div className="atelier-pro-archive__empty">
                    <FileArchive className="size-8 opacity-60" />
                    <p>{t('preview.archiveBinaryEntry')}</p>
                    <a
                      href={selectedEntryUrl}
                      download={selectedEntry.name}
                      className="atelier-pro-archive__download-link"
                    >
                      <Download className="size-3.5" />
                      <span>{t('preview.archiveDownloadEntry')}</span>
                    </a>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
