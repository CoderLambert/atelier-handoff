/**
 * @file Code Explorer IDE 工作区代码搜索视图（同时适配 ide-sidebar 与 ide-main 槽位）。
 * @implementation 按 projectId 隔离搜索结果并用请求代次防并发串台；采用可换行紧凑布局适配 200-380px 窄侧栏，点击结果行直达对应文件与行列号。
 * @updated 2026-12-20T20:29:00-08:00
 */
import type { FormEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Search } from 'lucide-react';
import { PLUGIN_ID, type CodeExplorerActions, type SearchMatch, type SearchResult } from './types';

export interface WorkspaceSearchSurfaceProps {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly variant?: 'sidebar' | 'surface';
}

export function WorkspaceSearchSurface({
  projectId,
  sdk,
  actions,
  variant = 'surface',
}: WorkspaceSearchSurfaceProps) {
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState('');
  const searchGenRef = useRef(0);

  // Isolate search results per projectId and invalidate any in-flight search request.
  useEffect(() => {
    searchGenRef.current += 1;
    setResult(null);
    setError('');
    setLoading(false);
  }, [projectId]);

  const runSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    const gen = ++searchGenRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await sdk.worker.call<SearchResult>('search.grep', {
        query: q,
        caseSensitive,
        regex: useRegex,
        maxMatches: 100,
      });
      if (searchGenRef.current !== gen) return;
      setResult(res);
    } catch (err) {
      if (searchGenRef.current !== gen) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (searchGenRef.current === gen) {
        setLoading(false);
      }
    }
  };

  const grouped = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    const matches = Array.isArray(result?.matches) ? result.matches : [];
    for (const m of matches) {
      const list = map.get(m.path) ?? [];
      list.push(m);
      map.set(m.path, list);
    }
    return [...map.entries()];
  }, [result]);

  return (
    <div
      data-plugin-id={PLUGIN_ID}
      className={variant === 'sidebar' ? 'ce-surface ce-surface--sidebar-search' : 'ce-surface'}
    >
      <form className="ce-search-form" onSubmit={(e) => void runSearch(e)}>
        <input
          type="text"
          className="ce-input ce-input--search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search workspace files..."
          aria-label="Search workspace files"
          spellCheck={false}
        />
        <div className="ce-search-controls">
          <button
            type="button"
            className="ce-btn ce-btn-outline"
            data-active={caseSensitive}
            aria-pressed={caseSensitive}
            onClick={() => setCaseSensitive((v) => !v)}
            title="Match case"
          >
            Aa
          </button>
          <button
            type="button"
            className="ce-btn ce-btn-outline"
            data-active={useRegex}
            aria-pressed={useRegex}
            onClick={() => setUseRegex((v) => !v)}
            title="Use regular expression"
          >
            .*
          </button>
          <button
            type="submit"
            className="ce-btn ce-btn-primary"
            disabled={loading || !query.trim()}
          >
            <Search size={12} aria-hidden="true" />
            {loading ? 'Searching...' : 'Search'}
          </button>
        </div>
      </form>

      {error && <div className="ce-error">{error}</div>}

      {result ? (
        <div className="ce-search-summary">
          {`${result.matches?.length || 0} match(es) in ${grouped.length} file(s) · scanned ${result.scannedFiles || 0} file(s)${result.truncated ? ' (capped)' : ''}`}
        </div>
      ) : (
        <div className="ce-search-summary">
          Tip: Click any match to open that file in the editor at the matching line.
        </div>
      )}

      <div className="ce-search-results">
        {grouped.map(([filePath, list]) => (
          <div key={filePath} className="ce-search-group">
            <div className="ce-search-group-hdr" title={filePath}>
              <span className="ce-search-group-path">{filePath}</span>
              <span className="ce-pill ce-pill--muted">{list.length}</span>
            </div>
            {list.map((m) => (
              <button
                key={`${m.path}:${m.line}:${m.column}`}
                type="button"
                className="ce-row ce-search-match"
                onClick={() => actions.openFileSurface(m.path, m.line, m.column, projectId)}
              >
                <span className="ce-search-line">{`:${m.line}`}</span>
                <span className="ce-row-label">{m.preview}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
