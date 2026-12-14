/**
 * @file 将 Atelier UI Catalog 的 24 个受控组件映射到工作台原生 React UI 组件。
 * @implementation 使用 defineRegistry 与 useBoundProp 绑定表单/页签双向状态，复用 @components/ui/* 与 chat/markdown 保持视觉和无障碍一致。
 * @updated 2026-12-14T00:20:00-08:00
 */
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Info,
} from 'lucide-react';
import { defineRegistry, useBoundProp } from '@json-render/react';
import { atelierUiCatalog } from '@shared/ui-catalog';
import { Badge, type BadgeProps } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import {
  Select as UiSelect,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Switch } from '@components/ui/switch';
import { Textarea } from '@components/ui/textarea';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';
import { Markdown } from '../markdown';

export interface UiFieldValidationEntry {
  label: string;
  valid: boolean;
}

export interface UiCardBridgeContextValue {
  onLinkClick?: (url: string, event: MouseEvent<HTMLAnchorElement>) => void;
  showValidationErrors?: boolean;
  registerFieldValidator?: (id: string, validator: () => UiFieldValidationEntry) => () => void;
}

export const UiCardBridgeContext = createContext<UiCardBridgeContextValue>({});

function useRequiredFieldValidation(
  fieldId: string,
  required: boolean | undefined,
  disabled: boolean | undefined,
  label: string | undefined,
  isValid: boolean,
): boolean {
  const { showValidationErrors, registerFieldValidator } = useContext(UiCardBridgeContext);
  const activeRequired = Boolean(required && !disabled);
  const latestRef = useRef<UiFieldValidationEntry>({ label: label ?? '', valid: isValid });
  latestRef.current = { label: label ?? '', valid: isValid };

  useEffect(() => {
    if (!activeRequired || !registerFieldValidator) return undefined;
    return registerFieldValidator(fieldId, () => latestRef.current);
  }, [activeRequired, fieldId, registerFieldValidator]);

  return Boolean(showValidationErrors && activeRequired && !isValid);
}

function mapBadgeVariant(
  variant?: 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'danger',
): BadgeProps['variant'] {
  if (variant === 'danger') return 'destructive';
  return variant ?? 'secondary';
}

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

function mapButtonVariant(
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger',
): 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' {
  switch (variant) {
    case 'primary':
      return 'default';
    case 'danger':
      return 'destructive';
    case 'secondary':
    case 'outline':
    case 'ghost':
      return variant;
    default:
      return 'outline';
  }
}

const GAP_CLASSES = {
  xs: 'gap-1.5',
  sm: 'gap-2.5',
  md: 'gap-3.5',
  lg: 'gap-5',
} as const;

const GRID_COLUMNS = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
} as const;

const TONE_TEXT = {
  default: 'text-foreground',
  muted: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-destructive',
} as const;

function CopyCodeButton({ code }: { code: string }) {
  const { t } = useUiTranslation('chat');
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="genui-code-copy"
      onClick={() => {
        void writeClipboardText(code).then(
          () => {
            setCopied(true);
            if (timerRef.current !== null && typeof window !== 'undefined') {
              window.clearTimeout(timerRef.current);
            }
            if (typeof window !== 'undefined') {
              timerRef.current = window.setTimeout(() => {
                setCopied(false);
                timerRef.current = null;
              }, 1600);
            }
          },
          () => undefined,
        );
      }}
    >
      {copied ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
      <span>{copied ? t('genui.copiedCode') : t('genui.copyCode')}</span>
    </Button>
  );
}

const noopAsyncAction = async () => undefined;

export const { registry: atelierUiRegistry } = defineRegistry(atelierUiCatalog, {
  components: {
    Card: ({ props, children, slots }) => {
      const content = (Array.isArray(children) ? children.length > 0 : Boolean(children))
        ? children
        : slots?.default;
      return (
        <section className={cn('genui-card', props.padded === false && 'genui-card-flush')}>
          {props.title || props.description || props.badge ? (
            <header className="genui-card-header">
              <div className="genui-card-heading">
                {props.title ? <h3 className="genui-card-title">{props.title}</h3> : null}
                {props.description ? (
                  <p className="genui-card-description">{props.description}</p>
                ) : null}
              </div>
              {props.badge ? (
                <Badge variant={mapBadgeVariant(props.badgeVariant)}>{props.badge}</Badge>
              ) : null}
            </header>
          ) : null}
          {content ? <div className="genui-card-body">{content}</div> : null}
        </section>
      );
    },

    Stack: ({ props, children, slots }) => {
      const horizontal = props.direction === 'horizontal';
      const content = (Array.isArray(children) ? children.length > 0 : Boolean(children))
        ? children
        : slots?.default;
      const alignMap = {
        start: 'items-start',
        center: 'items-center',
        end: 'items-end',
        stretch: 'items-stretch',
      } as const;
      const justifyMap = {
        start: 'justify-start',
        center: 'justify-center',
        end: 'justify-end',
        between: 'justify-between',
      } as const;
      return (
        <div
          className={cn(
            'flex min-w-0',
            horizontal ? 'flex-row' : 'flex-col',
            GAP_CLASSES[props.gap ?? 'sm'],
            props.align ? alignMap[props.align] : undefined,
            props.justify ? justifyMap[props.justify] : undefined,
            props.wrap ? 'flex-wrap' : undefined,
          )}
        >
          {content}
        </div>
      );
    },

    Grid: ({ props, children, slots }) => {
      const content = (Array.isArray(children) ? children.length > 0 : Boolean(children))
        ? children
        : slots?.default;
      return (
        <div
          className={cn(
            'grid min-w-0',
            GRID_COLUMNS[props.columns ?? 2],
            GAP_CLASSES[props.gap ?? 'sm'],
          )}
        >
          {content}
        </div>
      );
    },

    Tabs: ({ props, children, slots, bindings, emit }) => {
      const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
      const fallbackTab = props.defaultValue ?? props.tabs[0]?.id ?? '';
      const [localValue, setLocalValue] = useState(props.value ?? fallbackTab);
      useEffect(() => {
        if (bindings?.value && boundValue === undefined && fallbackTab) {
          setBoundValue(fallbackTab);
        }
      }, [bindings?.value, boundValue, fallbackTab, setBoundValue]);
      const active = bindings?.value ? (boundValue ?? fallbackTab) : localValue;
      const selectTab = (id: string) => {
        if (bindings?.value) setBoundValue(id);
        else setLocalValue(id);
        emit('change');
      };
      return (
        <div className="genui-tabs">
          <div className="genui-tabs-list" role="tablist">
            {props.tabs.map((tab) => {
              const selected = tab.id === active;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={cn('genui-tab-trigger', selected && 'is-active')}
                  onClick={() => selectTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  {tab.badge ? (
                    <Badge variant={selected ? 'default' : 'secondary'}>{tab.badge}</Badge>
                  ) : null}
                </button>
              );
            })}
          </div>
          {(Array.isArray(children) ? children.length > 0 : Boolean(children)) ? (
            <div className="genui-tabs-panel">{children}</div>
          ) : slots?.default ? (
            <div className="genui-tabs-panel">{slots.default}</div>
          ) : null}
        </div>
      );
    },

    Heading: ({ props }) => {
      const Tag = props.level ?? 'h3';
      return <Tag className={cn('genui-heading', `genui-heading-${Tag}`)}>{props.text}</Tag>;
    },

    Text: ({ props }) => {
      const sizeMap = { xs: 'text-xs', sm: 'text-sm', base: 'text-base' } as const;
      return (
        <p
          className={cn(
            'leading-relaxed',
            sizeMap[props.size ?? 'sm'],
            TONE_TEXT[props.tone ?? 'default'],
          )}
        >
          {props.content}
        </p>
      );
    },

    Markdown: ({ props }) => {
      const { onLinkClick } = useContext(UiCardBridgeContext);
      return (
        <div className="genui-markdown">
          <Markdown text={props.content} streaming={false} onLinkClick={onLinkClick} />
        </div>
      );
    },

    Badge: ({ props }) => <Badge variant={mapBadgeVariant(props.variant)}>{props.text}</Badge>,

    Metric: ({ props }) => (
      <div className="genui-metric">
        <span className="genui-metric-label">{props.label}</span>
        <div className="genui-metric-value-row">
          <span className={cn('genui-metric-value', TONE_TEXT[props.tone ?? 'default'])}>
            {String(props.value)}
          </span>
          {props.delta ? (
            <Badge
              variant={
                props.tone === 'danger'
                  ? 'destructive'
                  : props.tone === 'success' || props.tone === 'warning'
                    ? props.tone
                    : 'secondary'
              }
            >
              {props.delta}
            </Badge>
          ) : null}
        </div>
        {props.hint ? <span className="genui-metric-hint">{props.hint}</span> : null}
      </div>
    ),

    Alert: ({ props }) => {
      const tone = props.tone ?? 'info';
      const Icon =
        tone === 'success'
          ? CheckCircle2
          : tone === 'warning'
            ? AlertTriangle
            : tone === 'danger'
              ? AlertCircle
              : Info;
      return (
        <div className={cn('genui-alert', `genui-alert-${tone}`)} role="status">
          <Icon className="genui-alert-icon" aria-hidden="true" />
          <div className="genui-alert-body">
            {props.title ? <div className="genui-alert-title">{props.title}</div> : null}
            <p className="genui-alert-message">{props.message}</p>
          </div>
        </div>
      );
    },

    Table: ({ props }) => {
      const { t } = useUiTranslation('chat');
      return (
        <div className="genui-table-wrap">
          <table className={cn('genui-table', props.compact && 'is-compact')}>
            <thead>
              <tr>
                {props.columns.map((column) => (
                  <th key={column.key} style={{ textAlign: column.align ?? 'left' }}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {props.rows.length === 0 ? (
                <tr>
                  <td colSpan={props.columns.length} className="genui-table-empty">
                    {props.emptyText ?? t('genui.emptyTable')}
                  </td>
                </tr>
              ) : (
                props.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {props.columns.map((column) => {
                      const raw = row[column.key];
                      const text = raw === null || raw === undefined ? '—' : String(raw);
                      return (
                        <td key={column.key} style={{ textAlign: column.align ?? 'left' }}>
                          {column.badge && text !== '—' ? (
                            <Badge variant="secondary">{text}</Badge>
                          ) : (
                            text
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      );
    },

    CodeBlock: ({ props }) => {
      const { t } = useUiTranslation('chat');
      return (
        <div className="genui-code-block">
          {props.title || props.language || props.copyable !== false ? (
            <div className="genui-code-header">
              <span className="genui-code-title">
                {props.title ?? props.language ?? t('genui.defaultCodeTitle')}
              </span>
              {props.copyable !== false ? <CopyCodeButton code={props.code} /> : null}
            </div>
          ) : null}
          <pre className="genui-code-pre">
            <code>{props.code}</code>
          </pre>
        </div>
      );
    },

    KeyValueList: ({ props }) => (
      <dl className={cn('genui-kv-list', props.layout === 'inline' && 'is-inline')}>
        {props.items.map((item, idx) => (
          <div key={`${item.label}:${idx}`} className="genui-kv-item">
            <dt className="genui-kv-label">{item.label}</dt>
            <dd className={cn('genui-kv-value', TONE_TEXT[item.tone ?? 'default'])}>
              {String(item.value)}
            </dd>
          </div>
        ))}
      </dl>
    ),

    Divider: ({ props }) => (
      <div className="genui-divider" role="separator">
        <span className="genui-divider-line" aria-hidden="true" />
        {props.label ? <span className="genui-divider-label">{props.label}</span> : null}
        {props.label ? <span className="genui-divider-line" aria-hidden="true" /> : null}
      </div>
    ),

    Progress: ({ props }) => {
      const { t } = useUiTranslation('chat');
      const max = props.max ?? 100;
      const clamped = Math.min(max, Math.max(0, props.value));
      const pct = max > 0 ? (clamped / max) * 100 : 0;
      const showValue = props.showValue !== false;
      const readout = props.valueText ?? `${Math.round(pct)}%`;
      const tone = props.tone ?? 'default';
      return (
        <div className="genui-progress">
          {props.label || showValue ? (
            <div className="genui-progress-head">
              {props.label ? <span className="genui-progress-label">{props.label}</span> : <span />}
              {showValue ? (
                <span className={cn('genui-progress-value', TONE_TEXT[tone])}>{readout}</span>
              ) : null}
            </div>
          ) : null}
          <div
            className="genui-progress-track"
            role="progressbar"
            aria-label={props.label ?? t('genui.progressAriaLabel')}
            aria-valuemin={0}
            aria-valuemax={max}
            aria-valuenow={clamped}
            aria-valuetext={props.valueText}
          >
            <div className={cn('genui-progress-fill', `is-${tone}`)} style={{ width: `${pct}%` }} />
          </div>
        </div>
      );
    },

    Accordion: ({ props, bindings, emit }) => {
      const baseId = useId();
      const mode = props.type ?? 'single';
      const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
      const [localOpen, setLocalOpen] = useState<string[]>(() => {
        if (props.value) return [props.value];
        const firstDefault = props.defaultOpen?.[0];
        if (props.defaultOpen && firstDefault !== undefined) {
          return mode === 'single' ? [firstDefault] : [...props.defaultOpen];
        }
        return [];
      });

      const isControlledSingle = Boolean(bindings?.value && mode === 'single');
      const fallbackSingle = props.defaultOpen?.[0] ? [props.defaultOpen[0]] : [];
      const openIds = isControlledSingle
        ? boundValue === undefined
          ? fallbackSingle
          : boundValue
            ? [boundValue]
            : []
        : localOpen;

      const toggleItem = (itemId: string) => {
        const isOpen = openIds.includes(itemId);
        if (mode === 'single') {
          const nextId = isOpen ? '' : itemId;
          if (isControlledSingle) {
            setBoundValue(nextId);
          } else {
            setLocalOpen(nextId ? [nextId] : []);
          }
        } else {
          setLocalOpen((prev) =>
            prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId],
          );
        }
        emit('change');
      };

      return (
        <div className="genui-accordion">
          {props.items.map((item, idx) => {
            const expanded = openIds.includes(item.id);
            const triggerId = `${baseId}-trigger-${idx}`;
            const panelId = `${baseId}-panel-${idx}`;
            return (
              <div key={item.id} className={cn('genui-accordion-item', expanded && 'is-open')}>
                <button
                  id={triggerId}
                  type="button"
                  className="genui-accordion-trigger"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => toggleItem(item.id)}
                >
                  <span className="genui-accordion-title">{item.title}</span>
                  <span className="genui-accordion-meta">
                    {item.badge ? <Badge variant="secondary">{item.badge}</Badge> : null}
                    <ChevronDown
                      className={cn('genui-accordion-chevron size-4', expanded && 'is-open')}
                      aria-hidden="true"
                    />
                  </span>
                </button>
                {expanded ? (
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={triggerId}
                    className="genui-accordion-body"
                  >
                    {item.content}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      );
    },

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
              {props.description ? (
                <div className="genui-chart-desc">{props.description}</div>
              ) : null}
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
              {/* Subtle horizontal guide lines */}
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

    Button: ({ props, emit }) => (
      <Button
        type="button"
        variant={mapButtonVariant(props.variant)}
        size={props.size === 'md' ? 'default' : 'sm'}
        disabled={Boolean(props.disabled)}
        onClick={() => emit('press')}
      >
        {props.label}
      </Button>
    ),

    Input: ({ props, bindings, emit }) => {
      const { t } = useUiTranslation('chat');
      const id = useId();
      const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
      const [localValue, setLocalValue] = useState(props.value ?? '');
      const value = bindings?.value ? (boundValue ?? '') : localValue;
      const showError = useRequiredFieldValidation(
        id,
        props.required,
        props.disabled,
        props.label,
        value.trim().length > 0,
      );
      return (
        <div className="genui-field">
          {props.label ? (
            <label htmlFor={id} className="genui-field-label">
              {props.label}
              {props.required ? <span className="text-destructive ml-0.5">*</span> : null}
            </label>
          ) : null}
          <Input
            id={id}
            type={props.inputType ?? 'text'}
            value={value}
            placeholder={props.placeholder}
            required={props.required}
            disabled={props.disabled}
            aria-invalid={showError || undefined}
            onChange={(event) => {
              const next = event.target.value;
              if (bindings?.value) setBoundValue(next);
              else setLocalValue(next);
              emit('change');
            }}
          />
          {showError ? (
            <span className="genui-field-error" role="alert">
              {t('genui.fieldRequired')}
            </span>
          ) : null}
          {props.helperText ? <span className="genui-field-hint">{props.helperText}</span> : null}
        </div>
      );
    },

    Textarea: ({ props, bindings, emit }) => {
      const { t } = useUiTranslation('chat');
      const id = useId();
      const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
      const [localValue, setLocalValue] = useState(props.value ?? '');
      const value = bindings?.value ? (boundValue ?? '') : localValue;
      const showError = useRequiredFieldValidation(
        id,
        props.required,
        props.disabled,
        props.label,
        value.trim().length > 0,
      );
      return (
        <div className="genui-field">
          {props.label ? (
            <label htmlFor={id} className="genui-field-label">
              {props.label}
              {props.required ? <span className="text-destructive ml-0.5">*</span> : null}
            </label>
          ) : null}
          <Textarea
            id={id}
            rows={props.rows ?? 3}
            value={value}
            placeholder={props.placeholder}
            required={props.required}
            disabled={props.disabled}
            aria-invalid={showError || undefined}
            onChange={(event) => {
              const next = event.target.value;
              if (bindings?.value) setBoundValue(next);
              else setLocalValue(next);
              emit('change');
            }}
          />
          {showError ? (
            <span className="genui-field-error" role="alert">
              {t('genui.fieldRequired')}
            </span>
          ) : null}
          {props.helperText ? <span className="genui-field-hint">{props.helperText}</span> : null}
        </div>
      );
    },

    Select: ({ props, bindings, emit }) => {
      const { t } = useUiTranslation('chat');
      const id = useId();
      const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
      const options = Array.isArray(props.options) ? props.options : [];
      const [localValue, setLocalValue] = useState(props.value ?? options[0]?.value ?? '');
      const value = bindings?.value ? (boundValue ?? '') : localValue;
      const showError = useRequiredFieldValidation(
        id,
        props.required,
        props.disabled,
        props.label,
        value.trim().length > 0,
      );
      return (
        <div className="genui-field">
          {props.label ? (
            <label htmlFor={id} className="genui-field-label">
              {props.label}
              {props.required ? <span className="text-destructive ml-0.5">*</span> : null}
            </label>
          ) : null}
          <UiSelect
            value={value || undefined}
            disabled={props.disabled}
            onValueChange={(next) => {
              if (bindings?.value) setBoundValue(next);
              else setLocalValue(next);
              emit('change');
            }}
          >
            <SelectTrigger id={id} className="w-full" aria-invalid={showError || undefined}>
              <SelectValue placeholder={props.placeholder} />
            </SelectTrigger>
            <SelectContent position="popper" sideOffset={4}>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </UiSelect>
          {showError ? (
            <span className="genui-field-error" role="alert">
              {t('genui.fieldRequired')}
            </span>
          ) : null}
          {props.helperText ? <span className="genui-field-hint">{props.helperText}</span> : null}
        </div>
      );
    },

    Switch: ({ props, bindings, emit }) => {
      const id = useId();
      const [boundChecked, setBoundChecked] = useBoundProp<boolean>(
        props.checked,
        bindings?.checked,
      );
      const [localChecked, setLocalChecked] = useState(Boolean(props.checked));
      const checked = bindings?.checked ? Boolean(boundChecked) : localChecked;
      return (
        <div className="genui-switch-row">
          <div className="genui-switch-copy">
            <label htmlFor={id} className="genui-field-label">
              {props.label}
            </label>
            {props.description ? (
              <span className="genui-field-hint">{props.description}</span>
            ) : null}
          </div>
          <Switch
            id={id}
            checked={checked}
            disabled={props.disabled}
            onCheckedChange={(next) => {
              if (bindings?.checked) setBoundChecked(next);
              else setLocalChecked(next);
              emit('change');
            }}
          />
        </div>
      );
    },

    CheckboxGroup: ({ props, bindings, emit }) => {
      const { t } = useUiTranslation('chat');
      const id = useId();
      const [boundValue, setBoundValue] = useBoundProp<string[]>(props.value, bindings?.value);
      const [localValue, setLocalValue] = useState<string[]>(props.value ?? []);
      const selected = bindings?.value ? (Array.isArray(boundValue) ? boundValue : []) : localValue;
      const showError = useRequiredFieldValidation(
        id,
        props.required,
        props.disabled,
        props.label,
        selected.length > 0,
      );

      const toggle = (optionValue: string) => {
        const exists = selected.includes(optionValue);
        const next = exists
          ? selected.filter((item) => item !== optionValue)
          : [...selected, optionValue];
        if (bindings?.value) setBoundValue(next);
        else setLocalValue(next);
        emit('change');
      };

      return (
        <fieldset
          className="genui-field"
          disabled={props.disabled}
          aria-invalid={showError || undefined}
        >
          {props.label ? (
            <legend className="genui-field-label">
              {props.label}
              {props.required ? <span className="text-destructive ml-0.5">*</span> : null}
            </legend>
          ) : null}
          <div className="genui-checkbox-group">
            {(Array.isArray(props.options) ? props.options : []).map((option) => {
              const checked = selected.includes(option.value);
              return (
                <label
                  key={option.value}
                  className={cn('genui-checkbox-item', checked && 'is-checked')}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={props.disabled}
                    onChange={() => toggle(option.value)}
                  />
                  <span className="genui-checkbox-copy">
                    <span className="genui-checkbox-label">{option.label}</span>
                    {option.description ? (
                      <span className="genui-field-hint">{option.description}</span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
          {showError ? (
            <span className="genui-field-error" role="alert">
              {t('genui.fieldRequired')}
            </span>
          ) : null}
        </fieldset>
      );
    },

    RadioGroup: ({ props, bindings, emit }) => {
      const { t } = useUiTranslation('chat');
      const id = useId();
      const [boundValue, setBoundValue] = useBoundProp<string>(props.value, bindings?.value);
      const [localValue, setLocalValue] = useState<string>(props.value ?? '');
      const selected = bindings?.value ? (boundValue ?? '') : localValue;
      const showError = useRequiredFieldValidation(
        id,
        props.required,
        props.disabled,
        props.label,
        selected.trim().length > 0,
      );

      const selectOption = (optionValue: string) => {
        if (bindings?.value) setBoundValue(optionValue);
        else setLocalValue(optionValue);
        emit('change');
      };

      return (
        <fieldset
          className="genui-field"
          disabled={props.disabled}
          aria-invalid={showError || undefined}
        >
          {props.label ? (
            <legend className="genui-field-label">
              {props.label}
              {props.required ? <span className="text-destructive ml-0.5">*</span> : null}
            </legend>
          ) : null}
          <div
            className={cn(
              'genui-radio-group',
              props.orientation === 'horizontal' && 'is-horizontal',
            )}
            role="radiogroup"
          >
            {(Array.isArray(props.options) ? props.options : []).map((option) => {
              const checked = selected === option.value;
              return (
                <label
                  key={option.value}
                  className={cn('genui-checkbox-item', checked && 'is-checked')}
                >
                  <input
                    type="radio"
                    name={id}
                    value={option.value}
                    checked={checked}
                    disabled={props.disabled}
                    onChange={() => selectOption(option.value)}
                  />
                  <span className="genui-checkbox-copy">
                    <span className="genui-checkbox-label">{option.label}</span>
                    {option.description ? (
                      <span className="genui-field-hint">{option.description}</span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
          {showError ? (
            <span className="genui-field-error" role="alert">
              {t('genui.fieldRequired')}
            </span>
          ) : null}
        </fieldset>
      );
    },
  },
  actions: {
    send_reply: noopAsyncAction,
    copy_text: noopAsyncAction,
    open_url: noopAsyncAction,
    open_file: noopAsyncAction,
    open_panel: noopAsyncAction,
    create_ticket_draft: noopAsyncAction,
  },
});
