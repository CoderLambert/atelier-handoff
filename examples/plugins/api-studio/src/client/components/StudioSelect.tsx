/**
 * @file 提供无原生样式割裂的自定义下拉选择框（StudioSelect），支持明暗主题、Portal 视口自适应定位、键盘导航与焦点恢复。
 * @implementation 基于 combobox + listbox 无障碍语义实现，通过 createPortal 挂载至插件根容器并结合 getBoundingClientRect 计算固定定位与向上翻转，避免在弹窗或滚动表格中被 overflow 裁切。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { HostTooltip } from '../host-tooltip.js';

export interface StudioSelectOption {
  value: string;
  label: string;
  badge?: string;
  description?: string;
  dataMethod?: string;
  disabled?: boolean;
}

export interface StudioSelectProps {
  id?: string;
  value: string;
  options: readonly StudioSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md';
  align?: 'left' | 'right';
  className?: string;
  triggerClassName?: string;
  dataMethod?: string;
  style?: React.CSSProperties;
  title?: string;
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  minWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export function StudioSelect({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = '—',
  disabled = false,
  size = 'sm',
  align = 'left',
  className = '',
  triggerClassName = '',
  dataMethod,
  style,
  title,
}: StudioSelectProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [menuCoords, setMenuCoords] = useState<MenuCoords | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selectedIndex = useMemo(
    () => options.findIndex((opt) => opt.value === value),
    [options, value],
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const updateMenuPosition = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const gap = 4;
    const viewportPadding = 8;
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const openUp = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(260, Math.max(120, (openUp ? spaceAbove : spaceBelow) - gap));
    const minWidth = Math.max(rect.width, 112);

    if (align === 'right') {
      const right = Math.max(viewportPadding, window.innerWidth - rect.right);
      setMenuCoords({
        ...(openUp ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
        right,
        minWidth,
        maxHeight,
        placement: openUp ? 'top' : 'bottom',
      });
    } else {
      const maxLeft = Math.max(viewportPadding, window.innerWidth - minWidth - viewportPadding);
      const left = Math.max(viewportPadding, Math.min(rect.left, maxLeft));
      setMenuCoords({
        ...(openUp ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
        left,
        minWidth,
        maxHeight,
        placement: openUp ? 'top' : 'bottom',
      });
    }
  }, [align]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, selectedIndex]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuCoords(null);
      return;
    }
    updateMenuPosition();
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && !rootRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleViewportChange = () => updateMenuPosition();
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open, updateMenuPosition]);

  const moveActive = (delta: number) => {
    if (options.length === 0) return;
    let next = activeIndex < 0 ? 0 : activeIndex;
    for (let step = 0; step < options.length; step += 1) {
      next = (next + delta + options.length) % options.length;
      if (!options[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const commitOption = (opt: StudioSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      else moveActive(-1);
    } else if (e.key === 'Home' && open) {
      e.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (e.key === 'End' && open) {
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (activeIndex >= 0 && options[activeIndex]) {
        commitOption(options[activeIndex]);
      }
    } else if (e.key === 'Tab' && open) {
      setOpen(false);
    }
  };

  const portalHost =
    open && typeof document !== 'undefined'
      ? (rootRef.current?.closest('[data-plugin-id="community.api-studio"]') ?? document.body)
      : null;

  const menuElement =
    open && menuCoords ? (
      <div
        ref={menuRef}
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel}
        className="as-cselect-menu"
        data-portal="api-studio"
        data-align={align}
        data-placement={menuCoords.placement}
        style={{
          position: 'fixed',
          top: menuCoords.top,
          bottom: menuCoords.bottom,
          left: menuCoords.left,
          right: menuCoords.right,
          minWidth: menuCoords.minWidth,
          maxHeight: menuCoords.maxHeight,
        }}
      >
        {options.map((opt, idx) => {
          const selected = opt.value === value;
          const highlighted = idx === activeIndex;
          return (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={selected}
              disabled={opt.disabled}
              className="as-cselect-option"
              data-method={opt.dataMethod}
              data-selected={selected ? 'true' : 'false'}
              data-highlighted={highlighted ? 'true' : 'false'}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => commitOption(opt)}
            >
              <span className="as-cselect-check" aria-hidden="true">
                {selected && <Check size={12} />}
              </span>
              <span className="as-cselect-option-main">
                <span className="as-cselect-option-label">{opt.label}</span>
                {opt.description && (
                  <span className="as-cselect-option-desc as-tabular">{opt.description}</span>
                )}
              </span>
              {opt.badge && <span className="as-cselect-option-badge as-tabular">{opt.badge}</span>}
            </button>
          );
        })}
      </div>
    ) : null;

  return (
    <div
      ref={rootRef}
      className={`as-cselect ${className}`.trim()}
      data-size={size}
      data-open={open ? 'true' : 'false'}
      style={style}
    >
      <HostTooltip content={title ?? selectedOption?.label}>
        <button
          ref={triggerRef}
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listboxId : undefined}
          aria-label={ariaLabel}
          disabled={disabled}
          data-method={dataMethod}
          className={`as-cselect-trigger ${triggerClassName}`.trim()}
          onClick={() => !disabled && setOpen((prev) => !prev)}
          onKeyDown={handleTriggerKeyDown}
        >
          <span className="as-cselect-value">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span className="as-cselect-badge as-tabular">{selectedOption.badge}</span>
          )}
          <ChevronDown size={13} className="as-cselect-chevron" aria-hidden="true" />
        </button>
      </HostTooltip>

      {portalHost && menuElement ? createPortal(menuElement, portalHost) : null}
    </div>
  );
}
