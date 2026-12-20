/**
 * @file 渲染 Code Explorer IDE 的可折叠 Problems（问题）面板，按文件分组展示实时 LSP 诊断并支持一键跳转定位。
 * @implementation 遵循 Operate 紧凑密度与无障碍规范，支持 All/Errors/Warnings 过滤、roving tabIndex 键盘导航、Escape 关闭与 tabular-nums 行列号。
 * @updated 2026-12-20T15:57:00-08:00
 */
import type { KeyboardEvent } from 'react';
import { useMemo, useRef, useState } from 'react';
import type { LspDiagnostic } from '@atelier/plugin-sdk';
import { AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export interface ProblemsDrawerProps {
  readonly diagnostics: readonly LspDiagnostic[];
  readonly currentFilePath: string;
  readonly onSelectDiagnostic: (diagnostic: LspDiagnostic) => void;
  readonly onClose: () => void;
}

type ProblemFilter = 'all' | 'error' | 'warning';

const FILTER_ORDER: readonly ProblemFilter[] = ['all', 'error', 'warning'];

export function ProblemsDrawer({
  diagnostics,
  currentFilePath,
  onSelectDiagnostic,
  onClose,
}: ProblemsDrawerProps) {
  const [filter, setFilter] = useState<ProblemFilter>('all');
  const tabRefs = useRef<Record<ProblemFilter, HTMLButtonElement | null>>({
    all: null,
    error: null,
    warning: null,
  });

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

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = FILTER_ORDER.indexOf(filter);
    if (currentIndex < 0) return;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % FILTER_ORDER.length;
    else if (event.key === 'ArrowLeft')
      nextIndex = (currentIndex - 1 + FILTER_ORDER.length) % FILTER_ORDER.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = FILTER_ORDER.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      const nextFilter = FILTER_ORDER[nextIndex];
      if (nextFilter) {
        setFilter(nextFilter);
        tabRefs.current[nextFilter]?.focus();
      }
    }
  };

  const tabLabels: Record<ProblemFilter, string> = {
    all: `All (${counts.total})`,
    error: `Errors (${counts.errors})`,
    warning: `Warnings (${counts.warnings})`,
  };

  return (
    <section
      className="ce-problems-drawer"
      aria-label="Problems"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="ce-problems-header">
        <div className="ce-toolbar-group">
          <span className="ce-problems-title">Problems</span>
          <div
            className="ce-tabs"
            role="tablist"
            aria-label="Filter problems by severity"
            onKeyDown={handleTabKeyDown}
          >
            {FILTER_ORDER.map((tab) => {
              const active = filter === tab;
              return (
                <button
                  key={tab}
                  ref={(el) => {
                    tabRefs.current[tab] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`ce-problems-tab-${tab}`}
                  aria-selected={active}
                  aria-controls="ce-problems-tabpanel"
                  tabIndex={active ? 0 : -1}
                  className="ce-btn"
                  data-active={active}
                  onClick={() => setFilter(tab)}
                >
                  {tabLabels[tab]}
                </button>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          className="ce-icon-btn"
          onClick={onClose}
          title="Close Problems panel (Esc)"
          aria-label="Close Problems panel"
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>

      <div
        id="ce-problems-tabpanel"
        role="tabpanel"
        aria-labelledby={`ce-problems-tab-${filter}`}
        className="ce-problems-list"
      >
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
