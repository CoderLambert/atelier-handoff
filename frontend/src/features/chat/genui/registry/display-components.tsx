/**
 * @file GenUI 展示类组件实现（Heading、Text、Markdown、Badge、Metric、Alert、Table、CodeBlock、KeyValueList、Progress）。
 * @implementation 复用工作台原生 Badge、Markdown 与语义 Token，提供一致的只读信息呈现。
 * @updated 2026-12-26T06:23:00-08:00
 */
import { useContext } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { Components } from '@json-render/react';
import type { atelierUiCatalog } from '@shared/ui-catalog';
import { Badge } from '@components/ui/badge';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { Markdown } from '@features/chat/markdown';
import { UiCardBridgeContext } from './context';
import { CopyCodeButton, mapBadgeVariant, TONE_TEXT } from './shared';

type CatalogComponents = Components<typeof atelierUiCatalog>;

export type DisplayRegistryComponents = Pick<
  CatalogComponents,
  | 'Heading'
  | 'Text'
  | 'Markdown'
  | 'Badge'
  | 'Metric'
  | 'Alert'
  | 'Table'
  | 'CodeBlock'
  | 'KeyValueList'
  | 'Progress'
>;

export const displayRegistryComponents: DisplayRegistryComponents = {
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
};
