/**
 * @file 组合受控会话分隔树与每栏会话内容。
 * @implementation 持久状态由宿主统一维护，空间折叠、暂时最大化和撤销关闭只保留局部交互状态。
 * @updated 2027-01-01T16:44:51+08:00
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { panes } from '../model/tree';
import type { Pane } from '../model/types';
import { sessionGridMinimumSize } from './geometry';
import { PaneView } from './pane-view';
import { SplitView } from './split-view';
import { gridDropAction, reopenGridTab } from './tab-actions';
import type { ClosedGridTab, GridDrag, SessionGridPanesProps } from './types';

export function SessionGridPanes(props: SessionGridPanesProps) {
  return <ProjectSessionGrid key={props.layout.projectId} {...props} />;
}

function ProjectSessionGrid({
  layout,
  dispatch,
  focusOnly,
  draftActive,
  renderContent,
  tabLabel,
  onSelectSession,
  onInsufficientSpaceChange,
}: SessionGridPanesProps) {
  const element = useRef<HTMLDivElement>(null);
  const drag = useRef<GridDrag | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [maximizedRoot, setMaximizedRoot] = useState<string>();
  const [closed, setClosed] = useState<ClosedGridTab>();
  const leaves = useMemo(() => panes(layout.root), [layout.root]);
  const minimum = useMemo(() => sessionGridMinimumSize(layout.root), [layout.root]);

  useLayoutEffect(() => {
    const target = element.current;
    if (!target) return;
    const measure = () => {
      const width = target.clientWidth;
      const height = target.clientHeight;
      setSize((previous) =>
        previous?.width === width && previous.height === height ? previous : { width, height },
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  const insufficient =
    layout.root.kind === 'split' &&
    size !== undefined &&
    (size.width < minimum.width || size.height < minimum.height);
  useEffect(() => {
    onInsufficientSpaceChange?.(insufficient);
  }, [insufficient, onInsufficientSpaceChange]);

  const maximized = layout.root.kind === 'split' && maximizedRoot === layout.root.id;
  const focused = leaves.find((pane) => pane.id === layout.focus);
  const visible = (maximized || focusOnly || insufficient) && focused ? focused : layout.root;

  function undo() {
    if (!closed) return;
    dispatch(reopenGridTab(leaves, layout.focus, closed));
    setClosed(undefined);
  }

  function renderPane(pane: Pane) {
    const focused = pane.id === layout.focus;
    return (
      <PaneView
        pane={pane}
        panes={leaves}
        focused={focused}
        draftActive={draftActive}
        maximized={maximized}
        canMaximize={layout.root.kind === 'split' && ((!focusOnly && !insufficient) || maximized)}
        dispatch={dispatch}
        renderContent={renderContent}
        tabLabel={tabLabel}
        onSelectSession={onSelectSession}
        onUndo={focused && closed ? undo : undefined}
        onClose={(pane, sessionId) => {
          const index = pane.tabs.indexOf(sessionId);
          if (index < 0) return;
          setClosed({ paneId: pane.id, sessionId, index });
          dispatch({ type: 'close', sessionId });
        }}
        onToggleMaximize={() => {
          if (!focused) dispatch({ type: 'focus', paneId: pane.id });
          setMaximizedRoot(maximized ? undefined : layout.root.id);
        }}
        onDragStart={(item) => {
          drag.current = item;
        }}
        onDragEnd={() => {
          drag.current = null;
        }}
        onDrop={(destination, anchor) => {
          const action = gridDropAction(leaves, drag.current, destination, anchor);
          drag.current = null;
          if (action) dispatch(action);
        }}
      />
    );
  }

  return (
    <div
      ref={element}
      data-session-grid=""
      data-grid-maximized={maximized || undefined}
      data-grid-focus-only={focusOnly || insufficient || undefined}
      className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      <SplitView node={visible} dispatch={dispatch} renderPane={renderPane} />
    </div>
  );
}
