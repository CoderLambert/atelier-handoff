import type { FormEvent } from 'react';
import { useMemo, useState } from 'react';
import type { AtelierHostSDK, PluginSurfaceRenderProps } from '@atelier/plugin-sdk';
import { Search } from 'lucide-react';
import {
  PLUGIN_ID,
  type CodeExplorerActions,
  type SearchMatch,
  type SearchResult,
} from './types';

export interface WorkspaceSearchSurfaceProps extends PluginSurfaceRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

export function WorkspaceSearchSurface({ sdk, actions }: WorkspaceSearchSurfaceProps) {
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState('');

  const runSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setLoading(true);
    setError('');
    try {
      const res = await sdk.worker.call<SearchResult>('search.grep', {
        query: q,
        caseSensitive,
        regex: useRegex,
        maxMatches: 100,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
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
    <div data-plugin-id={PLUGIN_ID} className="ce-surface">
      <form className="ce-search-form" onSubmit={(e) => void runSearch(e)}>
        <input
          type="text"
          className="ce-input ce-input--search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search across workspace files (press Enter)..."
          autoFocus
        />
        <button
          type="button"
          className="ce-btn ce-btn-outline"
          data-active={caseSensitive}
          onClick={() => setCaseSensitive((v) => !v)}
          title="Match case"
        >
          Aa
        </button>
        <button
          type="button"
          className="ce-btn ce-btn-outline"
          data-active={useRegex}
          onClick={() => setUseRegex((v) => !v)}
          title="Use regular expression"
        >
          .*
        </button>
        <button
          type="submit"
          className="ce-btn ce-btn-primary"
          disabled={loading}
        >
          <Search size={12} aria-hidden="true" />
          {loading ? 'Searching...' : 'Search'}
        </button>
      </form>

      {error && <div className="ce-error">{error}</div>}

      {result ? (
        <div className="ce-search-summary">
          {`${result.matches?.length || 0} match(es) in ${grouped.length} file(s) · scanned ${result.scannedFiles || 0} file(s)${result.truncated ? ' (capped)' : ''}`}
        </div>
      ) : (
        <div className="ce-search-summary">
          Tip: Click any result row to jump directly to that file with the matching line highlighted.
        </div>
      )}

      <div className="ce-search-results">
        {grouped.map(([filePath, list]) => (
          <div key={filePath} className="ce-search-group">
            <div className="ce-search-group-hdr">
              <span>{filePath}</span>
              <span className="ce-pill ce-pill--muted">{list.length}</span>
            </div>
            {list.map((m) => (
              <button
                key={`${m.path}:${m.line}:${m.column}`}
                type="button"
                className="ce-row ce-search-match"
                onClick={() => actions.openFileSurface(m.path, m.line)}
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
