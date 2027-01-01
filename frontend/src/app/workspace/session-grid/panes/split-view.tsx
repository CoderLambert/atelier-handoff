/**
 * @file 把会话分隔节点映射为可调整的子栏。
 * @implementation 复用 react-resizable-panels 的指针和键盘分隔，仅保存用户确认的比例。
 * @updated 2027-01-01T16:44:51+08:00
 */
import { useId, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { Group, Panel, Separator, useGroupRef } from 'react-resizable-panels';
import { useUiTranslation } from '@/i18n';
import type { GridAction, GridNode, Pane } from '../model/types';
import { separatorSize, sessionGridMinimumSize } from './geometry';

interface SplitViewProps {
  node: GridNode;
  dispatch: (action: GridAction) => void;
  renderPane: (pane: Pane) => ReactNode;
}

export function SplitView({ node, ...props }: SplitViewProps) {
  if (node.kind === 'pane') return props.renderPane(node);
  return <SplitGroup key={node.id} node={node} {...props} />;
}

function SplitGroup({
  node,
  renderPane,
  dispatch,
}: Omit<SplitViewProps, 'node'> & { node: Extract<GridNode, { kind: 'split' }> }) {
  const { t } = useUiTranslation('workbench');
  const { axis, ratio, first, second } = node;
  const id = useId();
  const firstId = `${id}-first`;
  const secondId = `${id}-second`;
  const group = useGroupRef();
  const layout = useMemo(
    () => ({ [firstId]: 100 * ratio, [secondId]: 100 * (1 - ratio) }),
    [firstId, secondId, ratio],
  );
  useLayoutEffect(() => {
    group.current?.setLayout(layout);
  }, [group, layout]);

  const dimension = axis === 'horizontal' ? 'width' : 'height';
  const separator = axis === 'horizontal' ? { width: separatorSize } : { height: separatorSize };
  const equalize = () => dispatch({ type: 'resize', id: node.id, ratio: 0.5 });

  return (
    <Group
      groupRef={group}
      data-session-grid-split={node.id}
      className="min-h-0 min-w-0 flex-1"
      orientation={axis}
      defaultLayout={layout}
      onLayoutChanged={(sizes, meta) => {
        if (!meta.isUserInteraction) return;
        const percent = (meta.requestedLayout ?? sizes)[firstId];
        if (percent !== undefined && percent > 0 && percent < 100)
          dispatch({ type: 'resize', id: node.id, ratio: percent / 100 });
      }}
    >
      <Panel
        id={firstId}
        minSize={sessionGridMinimumSize(first)[dimension]}
        className="min-h-0 min-w-0"
      >
        <SplitView node={first} renderPane={renderPane} dispatch={dispatch} />
      </Panel>
      <Separator
        aria-label={t('grid.resize')}
        aria-description={t('grid.equalize')}
        className="bg-border hover:bg-primary focus-visible:bg-primary"
        style={separator}
        disableDoubleClick
        onDoubleClick={equalize}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            equalize();
          }
        }}
      />
      <Panel
        id={secondId}
        minSize={sessionGridMinimumSize(second)[dimension]}
        className="min-h-0 min-w-0"
      >
        <SplitView node={second} renderPane={renderPane} dispatch={dispatch} />
      </Panel>
    </Group>
  );
}
