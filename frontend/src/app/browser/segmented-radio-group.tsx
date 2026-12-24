/**
 * @file 提供符合 WAI-ARIA radiogroup 规范的轻量分段单选控件。
 * @implementation 支持 role="radiogroup"、role="radio"、aria-checked、roving tabIndex 与 ArrowLeft/ArrowRight/Home/End 键盘导航，替代原生单选框与非语义按钮组。
 * @updated 2026-12-23T01:40:00+08:00
 */
import { useRef, type KeyboardEvent } from 'react';
import { Button } from '@components/ui/button';

export interface SegmentedRadioOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export function SegmentedRadioGroup<T extends string>({
  ariaLabel,
  value,
  options,
  disabled = false,
  size = 'sm',
  onChange,
}: {
  ariaLabel: string;
  value: T;
  options: readonly SegmentedRadioOption<T>[];
  disabled?: boolean;
  size?: 'xs' | 'sm';
  onChange: (next: T) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled || options.length === 0) return;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % options.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + options.length) % options.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = options.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextOption = options[nextIndex];
    if (!nextOption) return;
    onChange(nextOption.value);
    refs.current[nextIndex]?.focus();
  }

  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={ariaLabel}>
      {options.map((option, index) => {
        const checked = option.value === value;
        return (
          <Button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            size={size}
            variant={checked ? 'secondary' : 'outline'}
            disabled={disabled}
            className="whitespace-nowrap shrink-0"
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(index, event)}
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}
