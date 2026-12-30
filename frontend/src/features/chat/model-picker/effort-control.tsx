/**
 * @file 提供推理深度选择控件（弹层内单点分段单选 + 独立模式下拉选择）。
 * @implementation 紧凑弹层底部采用 role="radiogroup" 分段胶囊，支持左右/Home/End 键漫游与固定深度禁用态；非紧凑模式保留共享 Select 控件。
 * @updated 2026-12-29T01:26:00-08:00
 */
import type { KeyboardEvent } from 'react';
import { Zap } from 'lucide-react';
import type { ReasoningEffort } from '@shared/types';
import { cn } from '@components/ui/utils';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { AppTooltip } from '@components/ui/tooltip';

const DEFAULT_VALUE = 'workspace-default';

export interface EffortOptionItem {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
}

export function EffortControl({
  id,
  inPopover,
  value,
  displayLabel,
  ariaLabel,
  helpId,
  title,
  groupLabel,
  options,
  disabled,
  invalid,
  open,
  onOpenChange,
  onChange,
}: {
  id: string;
  inPopover: boolean;
  value: string;
  displayLabel: string;
  ariaLabel: string;
  helpId: string;
  title: string;
  groupLabel: string;
  options: readonly EffortOptionItem[];
  disabled: boolean;
  invalid: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (effort?: ReasoningEffort) => void;
}) {
  function commitValue(next: string) {
    if (disabled) return;
    if (next === DEFAULT_VALUE) onChange(undefined);
    else onChange(next as ReasoningEffort);
  }

  if (inPopover) {
    const activeIndex = Math.max(
      0,
      options.findIndex((item) => item.value === value),
    );

    function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
      if (disabled || options.length === 0) return;
      let nextIndex = -1;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % options.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + options.length) % options.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = options.length - 1;
      if (nextIndex < 0) return;
      event.preventDefault();
      const target = options[nextIndex];
      if (!target) return;
      commitValue(target.value);
      const group = event.currentTarget.parentElement;
      const buttons = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
      buttons?.[nextIndex]?.focus();
    }

    return (
      <AppTooltip content={title} side="top">
        <div
          id={id}
          role="radiogroup"
          aria-label={ariaLabel}
          aria-describedby={helpId}
          aria-disabled={disabled || undefined}

          className={cn(
            'inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border-subtle bg-muted p-0.5',
            disabled && 'opacity-60',
          )}
        >
          {options.map((option, index) => {
            const checked = option.value === value;
            return (
              <AppTooltip
                key={option.value}
                content={option.hint ? `${option.label} · ${option.hint}` : option.label}
                side="top"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  disabled={disabled}
                  tabIndex={index === activeIndex ? 0 : -1}

                  onClick={() => commitValue(option.value)}
                  onKeyDown={(event) => handleKeyDown(event, index)}
                  className={cn(
                    'rounded-sm px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors',
                    checked
                      ? 'bg-card text-primary shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                    disabled && 'cursor-not-allowed',
                  )}
                >
                  {option.label}
                </button>
              </AppTooltip>
            );
          })}
        </div>
      </AppTooltip>
    );
  }

  return (
    <Select
      value={value}
      open={open && !disabled}
      onOpenChange={onOpenChange}
      disabled={disabled}
      onValueChange={commitValue}
    >
      <SelectTrigger
        id={id}
        size="sm"
        className="composer-ghost-select shrink-0 gap-1 border border-border/60 bg-background/50 px-2.5 text-xs font-medium hover:bg-accent/70"
        aria-label={ariaLabel}
        aria-describedby={helpId}
        aria-invalid={invalid}
        title={title}
      >
        <Zap
          className={cn(
            'size-3.5 shrink-0',
            value === 'off' ? 'text-muted-foreground/50' : 'text-muted-foreground',
          )}
          aria-hidden="true"
        />
        <SelectValue>{displayLabel}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" side="top" align="end" sideOffset={4}>
        <SelectGroup>
          <SelectLabel>{groupLabel}</SelectLabel>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} textValue={option.label}>
              <span>{option.label}</span>
              {option.hint ? (
                <span className="ml-2 text-xs text-muted-foreground">{option.hint}</span>
              ) : null}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
