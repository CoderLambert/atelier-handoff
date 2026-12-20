import type { ComponentType } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AtelierHostCodeViewerProps,
  AtelierHostSDK,
  AtelierHostWorkerStreamSubscription,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { Check, Copy, ExternalLink, FileDiff, Pin, RefreshCw, WrapText } from 'lucide-react';
import {
  copyText,
  formatBytes,
  inferLanguage,
  PLUGIN_ID,
  type CodeExplorerActions,
  type FileStatResponse,
  type ReadFileResponse,
} from './types';

export interface CodeViewerSurfaceProps extends PluginSurfaceRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

export function CodeViewerSurface({
  resourceKey,
  params,
  refreshSeq,
  projectId,
  sdk,
  actions,
}: CodeViewerSurfaceProps) {
  const CodeViewer = sdk.ui.components.CodeViewer as ComponentType<AtelierHostCodeViewerProps>;
  const filePath = String(params?.path || resourceKey || '');
  const initialHighlight = Number(params?.highlightLine) || 0;

  const [content, setContent] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [fileSize, setFileSize] = useState(0);
  const [wrapLines, setWrapLines] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [copiedPath, setCopiedPath] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [error, setError] = useState('');
  const [pinned, togglePin] = actions.usePinnedFiles(projectId);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isPinned = pinned.includes(filePath);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!filePath) return;
    let alive = true;
    let subscription: AtelierHostWorkerStreamSubscription | null = null;
    const chunks: string[] = [];
    setContent('');
    setError('');
    setStreaming(true);

    void sdk.worker
      .call<FileStatResponse>('fs.stat', { path: filePath })
      .then((st) => {
        if (alive && st?.size !== undefined) setFileSize(Number(st.size) || 0);
      })
      .catch(() => undefined);

    const load = async () => {
      try {
        const sub = await sdk.worker.openStream<string>(
          'stream.readFileChunks',
          { path: filePath },
          {
            onChunk: (chunk) => {
              if (!alive) return;
              chunks.push(String(chunk));
              setContent(chunks.join(''));
            },
            onEnd: () => {
              if (alive) setStreaming(false);
            },
            onError: (err) => {
              if (alive) {
                setStreaming(false);
                setError(err?.message || 'Stream error');
              }
            },
          },
        );
        if (!alive) {
          sub?.cancel();
          return;
        }
        subscription = sub;
      } catch {
        if (!alive) return;
        try {
          const fallback = await sdk.worker.call<ReadFileResponse>('fs.readFile', {
            path: filePath,
          });
          if (alive) {
            setContent(String(fallback?.content ?? ''));
            setStreaming(false);
          }
        } catch (err) {
          if (alive) {
            setStreaming(false);
            setError(err instanceof Error ? err.message : String(err));
          }
        }
      }
    };
    void load();
    return () => {
      alive = false;
      subscription?.cancel();
    };
  }, [filePath, refreshSeq, localRefresh, projectId, sdk]);

  const lineCount = useMemo(
    () => (content ? content.replace(/\r\n/gu, '\n').split('\n').length : 0),
    [content],
  );

  const highlightLines = useMemo(() => {
    const matched = new Set<number>();
    if (initialHighlight > 0) matched.add(initialHighlight);
    const q = findQuery.trim().toLowerCase();
    if (q && content) {
      const lines = content.replace(/\r\n/gu, '\n').split('\n');
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].toLowerCase().includes(q)) matched.add(i + 1);
      }
    }
    return [...matched];
  }, [content, findQuery, initialHighlight]);

  const handleCopyMention = () => {
    void copyText(`@${filePath}`)
      .then(() => {
        setCopiedPath(true);
        sdk.ui.toast({
          message: `Copied @${filePath}`,
          tone: 'success',
          durationMs: 1600,
        });
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedPath(false), 1500);
      })
      .catch(() => undefined);
  };

  if (error) {
    return (
      <div data-plugin-id={PLUGIN_ID} className="ce-surface">
        <div className="ce-error">{error}</div>
      </div>
    );
  }

  return (
    <div data-plugin-id={PLUGIN_ID} className="ce-surface">
      <div className="ce-toolbar">
        <div className="ce-toolbar-group">
          <span className="ce-meta-mono">
            {`${lineCount} lines${fileSize ? ` · ${formatBytes(fileSize)}` : ''}${streaming ? ' · streaming…' : ''}`}
          </span>
          {findQuery.trim() && (
            <span className="ce-pill ce-pill--active">
              {`${highlightLines.length} match${highlightLines.length === 1 ? '' : 'es'}`}
            </span>
          )}
        </div>
        <div className="ce-toolbar-group">
          <input
            type="text"
            className="ce-input ce-input--find"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Find in file..."
          />
          <button
            type="button"
            className="ce-btn ce-btn-outline"
            data-active={wrapLines}
            onClick={() => setWrapLines((v) => !v)}
            title="Toggle word wrap"
          >
            <WrapText size={12} aria-hidden="true" />
            Wrap
          </button>
          <button
            type="button"
            className="ce-btn ce-btn-outline"
            data-active={isPinned}
            onClick={() => togglePin(filePath)}
            title={isPinned ? 'Unpin file' : 'Pin file'}
          >
            <Pin size={12} aria-hidden="true" />
            {isPinned ? 'Pinned' : 'Pin'}
          </button>
          <button
            type="button"
            className="ce-btn ce-btn-outline"
            onClick={handleCopyMention}
            title="Copy @path for chat prompt"
          >
            {copiedPath ? (
              <Check size={12} aria-hidden="true" />
            ) : (
              <Copy size={12} aria-hidden="true" />
            )}
            @path
          </button>
          {sdk.workbench?.files?.openPreview && (
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              disabled={!filePath}
              onClick={() => {
                void sdk.workbench.files
                  .openPreview({
                    path: filePath,
                    line: initialHighlight > 0 ? initialHighlight : undefined,
                  })
                  .then((res) => {
                    if (!res.ok) {
                      sdk.ui.toast({
                        message: res.message || 'Unable to open host file preview.',
                        tone: 'warning',
                        durationMs: 2200,
                      });
                    }
                  })
                  .catch((err) => {
                    sdk.ui.toast({
                      message:
                        err instanceof Error ? err.message : 'Unable to open host file preview.',
                      tone: 'warning',
                      durationMs: 2200,
                    });
                  });
              }}
              title="Open in Workbench File Preview"
            >
              <ExternalLink size={12} aria-hidden="true" />
              Host Preview
            </button>
          )}
          <button
            type="button"
            className="ce-btn ce-btn-outline"
            onClick={() => actions.openDiffSurface(filePath)}
            title="Inspect Git diff for this file"
          >
            <FileDiff size={12} aria-hidden="true" />
            Diff
          </button>
          <button
            type="button"
            className="ce-icon-btn"
            onClick={() => setLocalRefresh((n) => n + 1)}
            title="Reload file"
          >
            <RefreshCw size={12} aria-hidden="true" />
          </button>
        </div>
      </div>

      <CodeViewer
        code={content}
        language={inferLanguage(filePath)}
        filePath={filePath}
        wrapLines={wrapLines}
        highlightLines={highlightLines}
        maxHeightClassName="max-h-[30vh]"
      />
    </div>
  );
}
