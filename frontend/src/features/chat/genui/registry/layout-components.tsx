/**
 * @file GenUI 布局与容器类组件实现（Card、Stack、Grid、Tabs、Divider、Accordion）。
 * @implementation 映射 Atelier UI Catalog 的容器与折叠导航组件，绑定页签和手风琴受控状态。
 * @updated 2026-12-26T06:23:00-08:00
 */
import { useEffect, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useBoundProp, type Components } from '@json-render/react';
import type { atelierUiCatalog } from '@shared/ui-catalog';
import { Badge } from '@components/ui/badge';
import { cn } from '@components/ui/utils';
import { GAP_CLASSES, GRID_COLUMNS, mapBadgeVariant, resolveSlotContent } from './shared';

type CatalogComponents = Components<typeof atelierUiCatalog>;

export type LayoutRegistryComponents = Pick<
  CatalogComponents,
  'Card' | 'Stack' | 'Grid' | 'Tabs' | 'Divider' | 'Accordion'
>;

export const layoutRegistryComponents: LayoutRegistryComponents = {
  Card: ({ props, children, slots }) => {
    const content = resolveSlotContent(children, slots);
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
    const content = resolveSlotContent(children, slots);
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
    const content = resolveSlotContent(children, slots);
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
    const content = resolveSlotContent(children, slots);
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
        {content ? <div className="genui-tabs-panel">{content}</div> : null}
      </div>
    );
  },

  Divider: ({ props }) => (
    <div className="genui-divider" role="separator">
      <span className="genui-divider-line" aria-hidden="true" />
      {props.label ? <span className="genui-divider-label">{props.label}</span> : null}
      {props.label ? <span className="genui-divider-line" aria-hidden="true" /> : null}
    </div>
  ),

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
};
