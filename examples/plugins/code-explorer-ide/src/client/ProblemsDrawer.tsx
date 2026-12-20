/**
 * @file 渲染 Code Explorer IDE 的可折叠 Problems（问题）面板，按文件分组展示实时 LSP 诊断并支持一键跳转定位。
 * @implementation 遵循 Operate 紧凑密度与无障碍规范，支持 All/Errors/Warnings 过滤、tabular-nums 行列号与键盘可达列表项。
 * @updated 2026-12-20T15:46:00-08:00
 */
import { useMemo, useState } from 'react';
import type { LspDiagnostic } from '@atelier/plugin-sdk';
import { AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export interface ProblemsDrawerProps {
  readonly diagnostics: readonly LspDiagnostic[];
  readonly currentFilePath: string;
  readonly onSelectDiagnostic: (diagnostic: LspDiagnostic) => void;
  readonly onClose: () => void;
}

type ProblemFilter = 'all' | 'error' | 'warning';

export function ProblemsDrawer({
  diagnostics,
  currentFilePath,
  onSelectDiagnostic,
  onClose,
}: ProblemsDrawerProps) {
  const [filter, setFilter] = useState<ProblemFilter>('all');

  const counts = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    for (const item of diagnostics) {
      if (item.severity === 'error') errors += 1;
      else if (item.severity === 'warning') warnings += 1;
    }
    return { total: diagnostics.length, errors, warnings };
  }, [diagnostics]);

  const grouped = useMemo(() => {
    const filtered =
      filter === 'all' ? diagnostics : diagnostics.filter((item) => item.severity === filter);
    const map = new Map<string, LspDiagnostic[]>();
    for (const item of filtered) {
      const list = map.get(item.path) ?? [];
      list.push(item);
      map.set(item.path, list);
    }
    return [...map.entries()].sort(([a], [b]) => {
      if (a === currentFilePath) return -1;
      if (b === currentFilePath) return 1;
      return a.localeCompare(b);
    });
  }, [currentFilePath, diagnostics, filter]);

  return (
    <section className="ce-problems-drawer" aria-label="Problems">
      <div className="ce-problems-header">
        <div className="ce-toolbar-group">
          <span className="ce-problems-title">Problems</span>
          <div className="ce-tabs" role="tablist" aria-label="Filter problems by severity">
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              className="ce-btn"
              data-active={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              {`All (${counts.total})`}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'error'}
              className="ce-btn"
              data-active={filter === 'error'}
              onClick={() => setFilter('error')}
            >
              {`Errors (${counts.errors})`}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'warning'}
              className="ce-btn"
              data-active={filter === 'warning'}
              onClick={() => setFilter('warning')}
            >
              {`Warnings (${counts.warnings})`}
            </button>
          </div>
        </div>
        <button
          type="button"
          className="ce-icon-btn"
          onClick={onClose}
          title="Close Problems panel"
          aria-label="Close Problems panel"
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>

      <div className="ce-problems-list">
        {grouped.length === 0 ? (
          <div className="ce-problems-empty">No problems detected in this filter.</div>
        ) : (
          grouped.map(([path, items]) => (
            <div key={path} className="ce-problems-group">
              <div className="ce-problems-group-header">
                <span className="ce-problems-path">{path}</span>
                <span className="ce-pill ce-pill--muted">{items.length}</span>
              </div>
              {items.map((item, idx) => (
                <button
                  key={`${item.path}:${item.line}:${item.column}:${idx}`}
                  type="button"
                  className="ce-problems-item"
                  onClick={() => onSelectDiagnostic(item)}
                >
                  <span
                    className={`ce-problems-icon ce-problems-icon--${item.severity}`}
                    aria-hidden="true"
                  >
                    {item.severity === 'error' ? (
                      <AlertCircle size={13} />
                    ) : item.severity === 'warning' ? (
                      <AlertTriangle size={13} />
                    ) : (
                      <Info size={13} />
                    )}
                  </span>
                  <span className="ce-problems-message">{item.message}</span>
                  {(item.source || item.code !== undefined) && (
                    <span className="ce-problems-code">
                      {[item.source, item.code !== undefined ? String(item.code) : '']
                        .filter(Boolean)
                        .join(' ')}
                    </span>
                  )}
                  <span className="ce-problems-loc">{`${item.line}:${item.column}`}</span>
                </button>
              ))}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
