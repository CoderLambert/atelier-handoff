/**
 * @file 提供符合工作台设计系统的无障碍自定义复选框组件。
 * @implementation 使用 role="checkbox" 语义按钮与主题化边框/主色填充替代浏览器原生 checkbox，支持键盘焦点环、禁用态与额外 data-* 属性透传。
 * @updated 2026-12-26T02:35:00-06:00
 */
import * as React from 'react';
import { Check, Minus } from 'lucide-react';
import { cn } from './utils';

export interface CheckboxProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onChange' | 'role'
> {
  readonly checked: boolean;
  readonly indeterminate?: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}

export const Checkbox = React.forwardRef<HTMLButtonElement, CheckboxProps>(function Checkbox(
  { checked, indeterminate = false, onCheckedChange, className, disabled, onClick, ...props },
  ref,
) {
  const isActive = checked || indeterminate;
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      data-state={indeterminate ? 'indeterminate' : checked ? 'checked' : 'unchecked'}
      disabled={disabled}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented && !disabled) {
          onCheckedChange(indeterminate ? true : !checked);
        }
      }}
      className={cn(
        'peer inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input bg-background text-primary-foreground shadow-xs transition-colors',
        'hover:border-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1',
        'disabled:cursor-not-allowed disabled:opacity-50',
        isActive && 'border-primary bg-primary text-primary-foreground',
        className,
      )}
      {...props}
    >
      {indeterminate ? (
        <Minus className="size-3 stroke-[2.5]" aria-hidden="true" />
      ) : checked ? (
        <Check className="size-3 stroke-[2.5]" aria-hidden="true" />
      ) : null}
    </button>
  );
});
