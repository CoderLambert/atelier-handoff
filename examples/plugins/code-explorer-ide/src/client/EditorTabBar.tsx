/**
 * @file 渲染 Code Explorer IDE 单实例工作台的横向多文件标签栏。
 * @implementation 遵循 DESIGN.md Operate 模式与 WAI-ARIA tablist 规范，支持同名文件父目录消歧、键盘左右切换、中键关闭、未保存脏圆点、文件级诊断指示与多标签批量清理菜单。
 * @updated 2026-12-20T18:39:00-08:00
 */
import type { KeyboardEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileCode2, Lock, MoreHorizontal, X } from 'lucide-react';
import type { DiagnosticCount } from './diagnostics-tree-counts';
import { computeTabDisambiguation, type EditorTabEntry } from './editor-tabs-store';
import { basename, fileAccentClass } from './types';

export interface EditorTabBarProps {
  readonly tabs: readonly EditorTabEntry[];
  readonly activePath: string | null;
  readonly diagnosticsByFile: ReadonlyMap<string, DiagnosticCount>;
  readonly onSelectTab: (filePath: string) => void;
  readonly onRequestCloseTab: (filePath: string) => void;
  readonly onCloseOtherTabs?: (keepPath: string) => void;
  readonly onCloseCleanTabs?: () => void;
}

export function EditorTabBar({
  tabs,
  activePath,
  diagnosticsByFile,
  onSelectTab,
  onRequestCloseTab,
  onCloseOtherTabs,
  onCloseCleanTabs,
}: EditorTabBarProps) {
  const tabRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const disambiguation = useMemo(() => computeTabDisambiguation(tabs.map((t) => t.path)), [tabs]);

  useEffect(() => {
    if (!activePath) return;
    tabRefs.current.get(activePath)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activePath]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setMenuOpen(false);
        menuBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  if (tabs.length === 0) return null;

  const hasOtherCleanTabs = Boolean(
    activePath && tabs.some((t) => t.path !== activePath && !t.isDirty),
  );
  const hasAnyCleanTabs = tabs.some((t) => !t.isDirty);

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
    <div className="ce-editor-tabs-bar">
      <div
        className="ce-editor-tabs"
        role="tablist"
        aria-label="Open files"
        onKeyDown={handleKeyDown}
      >
        {tabs.map((tab) => {
          const active = tab.path === activePath;
          const name = basename(tab.path);
          const dirHint = disambiguation.get(tab.path);
          const isExternalReadOnly = tab.path.startsWith('@external/');
          const diag = diagnosticsByFile.get(tab.path);
          const hasError = (diag?.errors ?? 0) > 0;
          const hasWarning = !hasError && (diag?.warnings ?? 0) > 0;

          return (
            <div
              key={tab.path}
              className="ce-editor-tab-wrap"
              data-active={active || undefined}
              data-dirty={tab.isDirty || undefined}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onRequestCloseTab(tab.path);
                }
              }}
            >
              <button
                ref={(el) => {
                  if (el) tabRefs.current.set(tab.path, el);
                  else tabRefs.current.delete(tab.path);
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
                {isExternalReadOnly && (
                  <Lock size={11} className="ce-tab-readonly-icon" aria-label="Read-only" />
                )}
                <span className="ce-editor-tab-label">{name}</span>
                {dirHint && <span className="ce-editor-tab-dir">{dirHint}</span>}
                {!isExternalReadOnly && tab.isDirty && (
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

      {tabs.length > 1 && (onCloseOtherTabs || onCloseCleanTabs) && (
        <div ref={menuWrapRef} className="ce-tabs-overflow">
          <button
            ref={menuBtnRef}
            type="button"
            className="ce-icon-btn"
            aria-label="Tab actions"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title={`Tab actions (${tabs.length} open)`}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <MoreHorizontal size={13} aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="ce-popover-menu" role="menu" aria-label="Tab actions">
              <div className="ce-popover-header">{`${tabs.length} open tabs`}</div>
              {onCloseOtherTabs && activePath && (
                <button
                  type="button"
                  role="menuitem"
                  className="ce-popover-item"
                  disabled={!hasOtherCleanTabs}
                  onClick={() => {
                    onCloseOtherTabs(activePath);
                    setMenuOpen(false);
                    menuBtnRef.current?.focus();
                  }}
                >
                  Close other saved tabs
                </button>
              )}
              {onCloseCleanTabs && (
                <button
                  type="button"
                  role="menuitem"
                  className="ce-popover-item"
                  disabled={!hasAnyCleanTabs}
                  onClick={() => {
                    onCloseCleanTabs();
                    setMenuOpen(false);
                    menuBtnRef.current?.focus();
                  }}
                >
                  Close all saved tabs
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
