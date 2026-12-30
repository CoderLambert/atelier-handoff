/**
 * @file 渲染单行提交图 SVG 拓扑单元格（节点圆点、透传竖线与平滑分支/合并贝塞尔曲线）。
 * @implementation 仅使用语义 CSS 变量着色并标记 aria-hidden="true"，限制最大可见泳道宽度并使用 overflow-hidden 防止挤压提交标题。
 * @updated 2026-12-30T04:22:00-08:00
 */
import { memo } from 'react';
import type { CommitGraphRowLayout } from './commit-graph-layout';

const MAX_VISIBLE_GRAPH_LANES = 8;

const LANE_COLORS = [
  'var(--ui-primary)',
  'var(--ui-success)',
  'var(--ui-warning)',
  'var(--ui-destructive)',
  'var(--ui-muted-foreground)',
] as const;

function laneColor(lane: number): string {
  return LANE_COLORS[lane % LANE_COLORS.length] ?? LANE_COLORS[0];
}

export interface CommitGraphCellProps {
  row: CommitGraphRowLayout;
  maxLanes: number;
  height?: number;
  laneWidth?: number;
}

export const CommitGraphCell = memo(function CommitGraphCell({
  row,
  maxLanes,
  height = 44,
  laneWidth = 14,
}: CommitGraphCellProps) {
  const effectiveLanes = Math.min(MAX_VISIBLE_GRAPH_LANES, Math.max(1, maxLanes));
  const width = effectiveLanes * laneWidth + 6;
  const midY = height / 2;
  const laneX = (lane: number) => lane * laneWidth + laneWidth / 2 + 3;
  const nodeX = laneX(row.lane);
  const nodeColor = laneColor(row.colorLane);

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-hidden"
      aria-hidden="true"
    >
      {row.passThroughLanes.map((lane) => {
        if (lane >= effectiveLanes) return null;
        const x = laneX(lane);
        return (
          <line
            key={`pass-${lane}`}
            x1={x}
            y1={0}
            x2={x}
            y2={height}
            stroke={laneColor(lane)}
            strokeWidth={1.75}
            strokeLinecap="round"
          />
        );
      })}

      {row.incomingFromLanes.map((fromLane) => {
        if (fromLane >= effectiveLanes && row.lane >= effectiveLanes) return null;
        const x1 = laneX(fromLane);
        const d =
          fromLane === row.lane
            ? `M ${x1} 0 L ${nodeX} ${midY}`
            : `M ${x1} 0 C ${x1} ${midY * 0.55}, ${nodeX} ${midY * 0.45}, ${nodeX} ${midY}`;
        return (
          <path
            key={`in-${fromLane}`}
            d={d}
            fill="none"
            stroke={laneColor(fromLane)}
            strokeWidth={1.75}
            strokeLinecap="round"
          />
        );
      })}

      {row.edgesToNext.map((edge, idx) => {
        if (edge.fromLane >= effectiveLanes && edge.toLane >= effectiveLanes) return null;
        const x1 = laneX(edge.fromLane);
        const x2 = laneX(edge.toLane);
        const d =
          edge.fromLane === edge.toLane
            ? `M ${x1} ${midY} L ${x2} ${height}`
            : `M ${x1} ${midY} C ${x1} ${midY + (height - midY) * 0.55}, ${x2} ${midY + (height - midY) * 0.45}, ${x2} ${height}`;
        return (
          <path
            key={`out-${edge.fromLane}-${edge.toLane}-${idx}`}
            d={d}
            fill="none"
            stroke={laneColor(edge.colorLane)}
            strokeWidth={1.75}
            strokeLinecap="round"
          />
        );
      })}

      {row.lane < effectiveLanes &&
        (row.isMerge ? (
          <>
            <circle
              cx={nodeX}
              cy={midY}
              r={5}
              fill="var(--ui-background)"
              stroke={nodeColor}
              strokeWidth={2}
            />
            <circle cx={nodeX} cy={midY} r={2} fill={nodeColor} />
          </>
        ) : (
          <circle
            cx={nodeX}
            cy={midY}
            r={3.5}
            fill={nodeColor}
            stroke="var(--ui-background)"
            strokeWidth={1.25}
          />
        ))}
    </svg>
  );
});
