/**
 * @file 键盘可达的分段单选组组件（替代原生 radio 控件）。
 * @implementation 实现 role="radiogroup" 与 roving tabindex，支持左右/上下方向键与 Home/End 导航及语义化明暗主题样式。
 * @updated 2026-12-26T06:41:00-08:00
 */
import { useRef, type KeyboardEvent } from 'react';

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
}

export function SegmentedRadioGroup<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
}: {
  readonly ariaLabel: string;
  readonly value: T;
  readonly options: readonly SegmentedOption<T>[];
  readonly onChange: (next: T) => void;
}) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const enabledIndices = options
      .map((opt, idx) => (opt.disabled ? -1 : idx))
      .filter((idx) => idx >= 0);
    if (enabledIndices.length <= 1) return;
    const pos = enabledIndices.indexOf(index);
    if (pos < 0) return;

    let targetIdx: number | undefined;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      targetIdx = enabledIndices[(pos + 1) % enabledIndices.length];
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      targetIdx = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (event.key === 'Home') {
      targetIdx = enabledIndices[0];
    } else if (event.key === 'End') {
      targetIdx = enabledIndices[enabledIndices.length - 1];
    }
    if (targetIdx === undefined) return;
    event.preventDefault();
    const targetOption = options[targetIdx];
    if (targetOption) {
      onChange(targetOption.value);
      buttonRefs.current[targetIdx]?.focus();
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex w-full rounded-md border border-border bg-muted/40 p-0.5"
    >
      {options.map((option, idx) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={option.disabled}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, idx)}
            className={`flex flex-1 flex-col items-center justify-center rounded-sm px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none ${
              selected
                ? 'bg-card font-medium text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>{option.label}</span>
            {option.hint && (
              <span className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                {option.hint}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
