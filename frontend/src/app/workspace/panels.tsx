/**
 * @file 管理工作区分栏和右侧面板尺寸。
 * @implementation 限制分隔条拖动范围并保留分栏宽度；左右栏折叠时均以 0px + inert + Activity 隐藏以保留组件状态与筛选上下文并暂停副作用，布局变化通知原生网页更新坐标。
 * @updated 2026-12-30T23:59:00+08:00
 */
import {
  Activity,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Group, Panel, Separator, useGroupRef } from 'react-resizable-panels';
import { useUiTranslation } from '@/i18n';
import {
  maxInspectorWidth,
  maxNavigationWidth,
  minInspectorWidth,
  minNavigationWidth,
  type WorkspaceLayout,
} from '@shared/workspace/workspace-layout';

export const workspaceLayoutEvent = 'atelier-workspace-layout';
const centerMinimum = 420;
const separatorWidth = 8;
function subscribeToViewport(notify: () => void) {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
}
const viewport = () => window.innerWidth;
export function useWorkspaceViewport() {
  return useSyncExternalStore(subscribeToViewport, viewport, () => 1280);
}

interface WorkspacePanelsProps {
  layout: WorkspaceLayout;
  width: number;
  showLeft: boolean;
  leftCollapsed?: boolean;
  showRight: boolean;
  rightCollapsed?: boolean;
  left: ReactNode;
  center: ReactNode;
  right: ReactNode;
  focusRight?: boolean;
  onChange: (layout: WorkspaceLayout) => void;
}

export function WorkspacePanels({
  layout,
  width,
  showLeft,
  leftCollapsed = false,
  showRight,
  rightCollapsed = false,
  left,
  center,
  right,
  focusRight = false,
  onChange,
}: WorkspacePanelsProps) {
  const { t } = useUiTranslation('navigation');
  const group = useGroupRef();
  const groupElement = useRef<HTMLDivElement>(null);
  const [groupWidth, setGroupWidth] = useState<number>();
  useLayoutEffect(() => {
    const element = groupElement.current;
    if (!element) return;
    setGroupWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setGroupWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const visibleLeft = showLeft && !leftCollapsed;
  const visibleRight = showRight && !rightCollapsed;
  const dockedRight = visibleRight && !focusRight;
  const usable =
    (groupWidth ?? width) - (Number(visibleLeft) + Number(dockedRight)) * separatorWidth;
  const centerMin = width < 768 ? 0 : centerMinimum;
  const leftMin = visibleLeft ? minNavigationWidth : 0;
  const leftMax = visibleLeft ? maxNavigationWidth : 0;
  const rightMin = dockedRight ? minInspectorWidth : 0;
  const leftWidth = visibleLeft ? Math.min(layout.recent.left, usable - centerMin - rightMin) : 0;
  const rightSpace = usable - centerMin - leftWidth;
  // Clamp the divider so it cannot resize navigation through the center.
  const rightMax = dockedRight ? Math.min(maxInspectorWidth, rightSpace) : 0;
  const rightWidth = dockedRight ? Math.min(rightMax, Math.max(rightMin, layout.recent.right)) : 0;
  const notifySlot = () => {
    window.dispatchEvent(new Event(workspaceLayoutEvent));
  };

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const handle = group.current;
      const current = handle?.getLayout();
      if (
        !handle ||
        !current ||
        !('conversation' in current) ||
        showLeft !== 'navigation' in current ||
        showRight !== 'inspector' in current
      )
        return;
      const percent = (pixels: number) => (100 * pixels) / usable;
      handle.setLayout({
        ...(showLeft ? { navigation: percent(leftWidth) } : {}),
        conversation: percent(usable - leftWidth - rightWidth),
        ...(showRight ? { inspector: percent(rightWidth) } : {}),
      });
      notifySlot();
    });
    return () => cancelAnimationFrame(frame);
  }, [group, showLeft, showRight, usable, leftWidth, rightWidth]);

  return (
    <Group
      groupRef={group}
      elementRef={groupElement}
      className="workspace-resizable"
      orientation="horizontal"
      disabled={focusRight}
      onLayoutChange={notifySlot}
      onLayoutChanged={(sizes, meta) => {
        if (!meta.isUserInteraction) return;
        const pixels = (percent: number | undefined) =>
          percent === undefined ? undefined : (percent * usable) / 100;
        const navigation = visibleLeft ? pixels(sizes.navigation) : undefined;
        const leftPixels =
          navigation !== undefined && Math.abs(navigation - leftWidth) < 1 ? undefined : navigation;
        const collapsed =
          leftPixels === undefined ? layout.collapsed : Math.round(leftPixels) === 0;
        const leftSize = collapsed ? undefined : leftPixels;
        const rightSize = pixels(sizes.inspector);
        const recent = {
          left:
            leftSize === undefined
              ? layout.recent.left
              : Math.max(minNavigationWidth, Math.min(maxNavigationWidth, Math.round(leftSize))),
          right:
            !dockedRight || rightSize === undefined || Math.abs(rightSize - rightWidth) < 1
              ? layout.recent.right
              : Math.max(minInspectorWidth, Math.min(maxInspectorWidth, Math.round(rightSize))),
        };
        if (
          collapsed !== layout.collapsed ||
          recent.left !== layout.recent.left ||
          recent.right !== layout.recent.right
        )
          onChange({ ...layout, recent, collapsed });
      }}
    >
      {showLeft && (
        <Panel
          id="navigation"
          inert={focusRight || leftCollapsed}
          aria-hidden={leftCollapsed || undefined}
          className="workspace-pane"
          collapsible
          collapsedSize={0}
          defaultSize={leftWidth}
          minSize={leftMin}
          maxSize={leftMax}
          groupResizeBehavior="preserve-pixel-size"
        >
          <Activity mode={leftCollapsed ? 'hidden' : 'visible'}>{left}</Activity>
        </Panel>
      )}
      {visibleLeft && (
        <Separator
          id="resize-navigation"
          inert={focusRight}
          className="workspace-separator"
          aria-label={t('panels.resizeNavigation')}
        />
      )}
      <Panel id="conversation" className="workspace-pane" minSize={centerMin} inert={focusRight}>
        {center}
      </Panel>
      {dockedRight && (
        <Separator
          id="resize-inspector"
          inert={focusRight}
          className="workspace-separator"
          aria-label={t('panels.resizeRight')}
        />
      )}
      {showRight && (
        <Panel
          id="inspector"
          className="workspace-pane"
          inert={rightCollapsed}
          aria-hidden={rightCollapsed || undefined}
          defaultSize={rightWidth}
          minSize={rightMin}
          maxSize={rightMax}
          groupResizeBehavior="preserve-pixel-size"
        >
          <Activity mode={rightCollapsed ? 'hidden' : 'visible'}>
            <div
              className="workspace-right-tool"
              data-right-panel=""
              data-expanded={focusRight || undefined}
            >
              {right}
            </div>
          </Activity>
        </Panel>
      )}
    </Group>
  );
}
