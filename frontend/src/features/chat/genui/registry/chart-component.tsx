/**
 * @file GenUI SVG 图表组件实现（柱状图与折线面积图）。
 * @implementation 使用语义 CSS 变量绘制响应式柱状图和折线图，自动抽稀坐标轴标签并支持空状态提示。
 * @updated 2026-12-26T06:23:00-08:00
 */
import type { Components } from '@json-render/react';
import type { atelierUiCatalog } from '@shared/ui-catalog';
import { useUiTranslation } from '@/i18n';

type CatalogComponents = Components<typeof atelierUiCatalog>;

export type ChartRegistryComponents = Pick<CatalogComponents, 'Chart'>;

const CHART_TONE_COLOR: Record<'default' | 'success' | 'warning' | 'danger', string> = {
  default: 'var(--ui-primary)',
  success: 'var(--ui-success)',
  warning: 'var(--ui-warning)',
  danger: 'var(--ui-destructive)',
};

function formatChartValue(value: number, unit?: string): string {
  const num = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
  if (!unit) return num;
  return unit === '%' ? `${num}%` : `${num} ${unit}`;
}

function truncateAxisLabel(label: string, maxLen = 10): string {
  return label.length > maxLen ? `${label.slice(0, maxLen - 1)}…` : label;
}

export const chartRegistryComponents: ChartRegistryComponents = {
  Chart: ({ props }) => {
    const { t } = useUiTranslation('chat');
    const height = props.height ?? 180;
    const showValues = props.showValues !== false;
    const width = 480;
    const padTop = 24;
    const padBottom = 28;
    const padX = 28;
    const plotW = width - padX * 2;
    const plotH = Math.max(60, height - padTop - padBottom);
    const data = props.data;
    const axisLabelStep = data.length > 10 ? Math.ceil(data.length / 8) : 1;
    const shouldShowAxisLabel = (idx: number) =>
      idx === 0 || idx === data.length - 1 || idx % axisLabelStep === 0;

    return (
      <div className="genui-chart">
        {props.title || props.description ? (
          <div className="genui-chart-head">
            {props.title ? <div className="genui-chart-title">{props.title}</div> : null}
            {props.description ? <div className="genui-chart-desc">{props.description}</div> : null}
          </div>
        ) : null}
        {data.length === 0 ? (
          <div className="genui-chart-empty">{props.emptyText ?? t('genui.emptyChart')}</div>
        ) : (
          <svg
            className="genui-chart-svg"
            viewBox={`0 0 ${width} ${height}`}
            height={height}
            role="img"
            aria-label={props.title ?? t('genui.chartAriaLabel')}
          >
            {[0, 0.5, 1].map((ratio) => {
              const y = padTop + plotH * ratio;
              return (
                <line
                  key={ratio}
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  className="genui-chart-grid"
                />
              );
            })}
            {props.type === 'bar'
              ? (() => {
                  const values = data.map((d) => d.value);
                  const minVal = Math.min(0, ...values);
                  const rawMax = Math.max(0, ...values);
                  const maxVal = rawMax === minVal ? minVal + 1 : rawMax;
                  const range = maxVal - minVal;
                  const zeroY = padTop + ((maxVal - 0) / range) * plotH;
                  const slotW = plotW / data.length;
                  const barW = Math.min(44, Math.max(12, slotW * 0.58));

                  return data.map((point, idx) => {
                    const cx = padX + slotW * idx + slotW / 2;
                    const valY = padTop + ((maxVal - point.value) / range) * plotH;
                    const barY = Math.min(valY, zeroY);
                    const barH = Math.max(2, Math.abs(zeroY - valY));
                    const fill = CHART_TONE_COLOR[point.tone ?? 'default'];
                    const formatted = formatChartValue(point.value, props.unit);
                    return (
                      <g key={`${point.label}:${idx}`}>
                        <title>{`${point.label}: ${formatted}`}</title>
                        <rect
                          x={cx - barW / 2}
                          y={barY}
                          width={barW}
                          height={barH}
                          rx={4}
                          fill={fill}
                          className="genui-chart-bar"
                        />
                        {showValues ? (
                          <text
                            x={cx}
                            y={Math.max(12, barY - 5)}
                            textAnchor="middle"
                            className="genui-chart-val"
                          >
                            {formatted}
                          </text>
                        ) : null}
                        {shouldShowAxisLabel(idx) ? (
                          <text
                            x={cx}
                            y={height - 8}
                            textAnchor="middle"
                            className="genui-chart-axis"
                          >
                            {truncateAxisLabel(point.label)}
                          </text>
                        ) : null}
                      </g>
                    );
                  });
                })()
              : (() => {
                  const values = data.map((d) => d.value);
                  const rawMin = Math.min(...values);
                  const rawMax = Math.max(...values);
                  const minVal =
                    rawMax === rawMin
                      ? rawMin - 1
                      : rawMin > 0 && rawMin / rawMax < 0.35
                        ? 0
                        : rawMin;
                  const maxVal = rawMax === rawMin ? rawMax + 1 : rawMax;
                  const range = maxVal - minVal;
                  const coords = data.map((point, idx) => {
                    const x =
                      data.length === 1
                        ? padX + plotW / 2
                        : padX + (plotW / (data.length - 1)) * idx;
                    const y = padTop + ((maxVal - point.value) / range) * plotH;
                    return { x, y, point };
                  });
                  const linePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
                  const firstCoord = coords[0];
                  const lastCoord = coords.at(-1);
                  const areaPoints =
                    coords.length > 1 && firstCoord && lastCoord
                      ? `${firstCoord.x},${padTop + plotH} ${linePoints} ${lastCoord.x},${padTop + plotH}`
                      : '';
                  const strokeColor = CHART_TONE_COLOR[data[data.length - 1]?.tone ?? 'default'];

                  return (
                    <g>
                      {areaPoints ? (
                        <polygon
                          points={areaPoints}
                          fill={strokeColor}
                          className="genui-chart-area"
                        />
                      ) : null}
                      {coords.length > 1 ? (
                        <polyline
                          points={linePoints}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={2.25}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                      ) : null}
                      {coords.map(({ x, y, point }, idx) => {
                        const fill = CHART_TONE_COLOR[point.tone ?? 'default'];
                        const formatted = formatChartValue(point.value, props.unit);
                        return (
                          <g key={`${point.label}:${idx}`}>
                            <title>{`${point.label}: ${formatted}`}</title>
                            <circle
                              cx={x}
                              cy={y}
                              r={3.75}
                              fill={fill}
                              className="genui-chart-dot"
                            />
                            {showValues ? (
                              <text
                                x={x}
                                y={Math.max(12, y - 8)}
                                textAnchor="middle"
                                className="genui-chart-val"
                              >
                                {formatted}
                              </text>
                            ) : null}
                            {shouldShowAxisLabel(idx) ? (
                              <text
                                x={x}
                                y={height - 8}
                                textAnchor="middle"
                                className="genui-chart-axis"
                              >
                                {truncateAxisLabel(point.label)}
                              </text>
                            ) : null}
                          </g>
                        );
                      })}
                    </g>
                  );
                })()}
          </svg>
        )}
      </div>
    );
  },
};
