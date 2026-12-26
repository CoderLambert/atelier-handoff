/**
 * @file 提供符合工作台设计系统的无障碍自定义单选指示器按钮。
 * @implementation 使用 role="radio" 语义按钮与主题化圆点指示器替代原生 input[type="radio"]，配合外层 role="radiogroup" 支持 roving tabIndex 与方向键切换。
 * @updated 2026-12-26T02:35:00-06:00
 */
import * as React from 'react';
import { cn } from './utils';

export interface RadioItemProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onChange' | 'role'
> {
  readonly value: string;
  readonly checked: boolean;
  readonly onSelectValue: (value: string) => void;
  readonly optionValues?: readonly string[];
  readonly optionIndex?: number;
}

export const RadioItem = React.forwardRef<HTMLButtonElement, RadioItemProps>(function RadioItem(
  {
    value,
    checked,
    onSelectValue,
    optionValues,
    optionIndex,
    className,
    disabled,
    onClick,
    onKeyDown,
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      role="radio"
      aria-checked={checked}
      data-state={checked ? 'checked' : 'unchecked'}
      data-value={value}
      disabled={disabled}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!event.defaultPrevented && optionValues && optionIndex !== undefined) {
          handleRadioGroupKeyDown(event, optionIndex, optionValues, onSelectValue, disabled);
        }
      }}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented && !disabled) {
          onSelectValue(value);
        }
      }}
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-input bg-background transition-colors',
        'hover:border-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1',
        'disabled:cursor-not-allowed disabled:opacity-50',
        checked && 'border-primary',
        className,
      )}
      {...props}
    >
      {checked ? <span className="size-2 rounded-full bg-primary" aria-hidden="true" /> : null}
    </button>
  );
});

export function handleRadioGroupKeyDown(
  event: React.KeyboardEvent,
  index: number,
  values: readonly string[],
  onSelectValue: (value: string) => void,
  disabled?: boolean,
): void {
  if (disabled || values.length === 0) return;
  const radios = event.currentTarget
    .closest('[role="radiogroup"]')
    ?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
  const isItemDisabled = (candidate: number): boolean => Boolean(radios?.[candidate]?.disabled);
  const findEnabled = (start: number, step: 1 | -1): number => {
    for (let offset = 0; offset < values.length; offset += 1) {
      const candidate = (start + step * offset + values.length) % values.length;
      if (!isItemDisabled(candidate)) return candidate;
    }
    return -1;
  };
  let nextIndex = -1;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    nextIndex = findEnabled((index + 1) % values.length, 1);
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    nextIndex = findEnabled((index - 1 + values.length) % values.length, -1);
  } else if (event.key === 'Home') {
    nextIndex = findEnabled(0, 1);
  } else if (event.key === 'End') {
    nextIndex = findEnabled(values.length - 1, -1);
  }
  if (nextIndex >= 0) {
    event.preventDefault();
    const nextValue = values[nextIndex];
    if (nextValue !== undefined) {
      onSelectValue(nextValue);
      radios?.[nextIndex]?.focus();
    }
  }
}
