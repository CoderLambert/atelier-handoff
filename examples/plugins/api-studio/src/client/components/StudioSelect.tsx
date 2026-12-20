/**
 * @file 提供无原生样式割裂的自定义下拉选择框（StudioSelect），支持明暗主题、键盘导航与焦点恢复。
 * @implementation 基于 combobox + listbox 无障碍语义实现，支持上下箭头/Home/End/Escape 快捷键、外部点击关闭、选项徽章/副标题及 tabular-nums 排版，替代原生 <select>。
 * @updated 2026-12-20T01:00:00-08:00
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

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
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();

  const selectedIndex = useMemo(
    () => options.findIndex((opt) => opt.value === value),
    [options, value],
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!open) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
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
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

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

  return (
    <div
      ref={rootRef}
      className={`as-cselect ${className}`.trim()}
      data-size={size}
      data-open={open ? 'true' : 'false'}
      style={style}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        title={title ?? selectedOption?.label}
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

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className="as-cselect-menu"
          data-align={align}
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
                {opt.badge && (
                  <span className="as-cselect-option-badge as-tabular">{opt.badge}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
