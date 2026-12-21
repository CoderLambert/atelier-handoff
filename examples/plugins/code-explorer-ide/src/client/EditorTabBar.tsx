/**
 * @file 渲染 Code Explorer IDE 单实例工作台的横向多文件标签栏。
 * @implementation 遵循 DESIGN.md Operate 模式与 WAI-ARIA tablist 规范，支持键盘左右切换、中键关闭、未保存脏圆点与文件级错误/警告指示。
 * @updated 2026-12-20T16:46:00-08:00
 */
import type { KeyboardEvent } from 'react';
import { useRef } from 'react';
import { FileCode2, X } from 'lucide-react';
import type { DiagnosticCount } from './diagnostics-tree-counts';
import type { EditorTabEntry } from './editor-tabs-store';
import { basename, fileAccentClass } from './types';

export interface EditorTabBarProps {
  readonly tabs: readonly EditorTabEntry[];
  readonly activePath: string | null;
  readonly diagnosticsByFile: ReadonlyMap<string, DiagnosticCount>;
  readonly onSelectTab: (filePath: string) => void;
  readonly onRequestCloseTab: (filePath: string) => void;
}

export function EditorTabBar({
  tabs,
  activePath,
  diagnosticsByFile,
  onSelectTab,
  onRequestCloseTab,
}: EditorTabBarProps) {
  const tabRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

  if (tabs.length === 0) return null;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = tabs.findIndex((t) => t.path === activePath);
    if (idx < 0) return;
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = tabs.length - 1;

    if (nextIdx !== null) {
      event.preventDefault();
      const target = tabs[nextIdx];
      if (target) {
        onSelectTab(target.path);
        tabRefs.current.get(target.path)?.focus();
      }
    }
  };

  return (
    <div
      className="ce-editor-tabs"
      role="tablist"
      aria-label="Open files"
      onKeyDown={handleKeyDown}
    >
      {tabs.map((tab) => {
        const active = tab.path === activePath;
        const name = basename(tab.path);
        const diag = diagnosticsByFile.get(tab.path);
        const hasError = (diag?.errors ?? 0) > 0;
        const hasWarning = !hasError && (diag?.warnings ?? 0) > 0;

        return (
          <div
            key={tab.path}
            className="ce-editor-tab-wrap"
            data-active={active || undefined}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                onRequestCloseTab(tab.path);
              }
            }}
          >
            <button
              ref={(el) => {
                if (el) tabRefs.current.set(tab.path, el); else tabRefs.current.delete(tab.path);
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className="ce-editor-tab"
              title={tab.path}
              onClick={() => onSelectTab(tab.path)}
            >
              <FileCode2
                size={12}
                className={`ce-file-icon ${fileAccentClass(name)}`}
                aria-hidden="true"
              />
              <span className="ce-editor-tab-label">{name}</span>
              {tab.isDirty && (
                <span className="ce-tab-dirty-dot" title="Unsaved changes" aria-label="Unsaved" />
              )}
              {hasError && (
                <span className="ce-tab-diag ce-tab-diag--error" title={`${diag?.errors} errors`}>
                  {diag?.errors}
                </span>
              )}
              {hasWarning && (
                <span
                  className="ce-tab-diag ce-tab-diag--warning"
                  title={`${diag?.warnings} warnings`}
                >
                  {diag?.warnings}
                </span>
              )}
            </button>
            <button
              type="button"
              className="ce-editor-tab-close"
              aria-label={`Close ${name}`}
              title={`Close ${name}`}
              onClick={(e) => {
                e.stopPropagation();
                onRequestCloseTab(tab.path);
              }}
            >
              <X size={11} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
