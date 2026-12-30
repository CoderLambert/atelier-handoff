/**
 * @file 提供基于 Radix UI 的 shadcn 风格 Tooltip 提示组件。
 * @implementation 封装 TooltipProvider、Tooltip、TooltipTrigger、TooltipContent 与便捷包装 AppTooltip，复用工作台浮层主题令牌与动效规范，并透传外层 Radix Trigger（如 DropdownMenuTrigger/PopoverTrigger asChild）注入的事件与属性。
 * @updated 2026-12-30T23:59:00+08:00
 */
import * as Primitive from '@radix-ui/react-tooltip';
import { Slot } from '@radix-ui/react-slot';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { cn } from './utils';

export function TooltipProvider({
  delayDuration = 280,
  skipDelayDuration = 120,
  ...props
}: ComponentProps<typeof Primitive.Provider>) {
  return (
    <Primitive.Provider
      delayDuration={delayDuration}
      skipDelayDuration={skipDelayDuration}
      {...props}
    />
  );
}

export const Tooltip = Primitive.Root;
export const TooltipTrigger = Primitive.Trigger;

export function TooltipContent({
  className,
  sideOffset = 6,
  collisionPadding = 12,
  ...props
}: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'z-(--z-tooltip) max-w-xs break-words rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs leading-snug text-popover-foreground shadow-(--ui-shadow-overlay) outline-none select-none pointer-events-none animate-in fade-in-0 zoom-in-95',
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}

export interface AppTooltipProps extends Omit<
  ComponentProps<typeof Primitive.Trigger>,
  'asChild' | 'children' | 'content'
> {
  content: ReactNode;
  children: ReactElement;
  side?: ComponentProps<typeof Primitive.Content>['side'];
  align?: ComponentProps<typeof Primitive.Content>['align'];
  sideOffset?: number;
  contentClassName?: string;
}

/**
 * 便捷单行提示包装器；当 content 为空或仅为空白字符串时直接透传子节点，并保留外层 Radix Trigger 注入的属性。
 */
export function AppTooltip({
  content,
  children,
  side = 'top',
  align = 'center',
  sideOffset = 6,
  contentClassName,
  ...triggerProps
}: AppTooltipProps) {
  if (
    content === null ||
    content === undefined ||
    content === false ||
    (typeof content === 'string' && content.trim().length === 0)
  ) {
    return Object.keys(triggerProps).length > 0 ? (
      <Slot {...triggerProps}>{children}</Slot>
    ) : (
      children
    );
  }
  const isDisabled = Boolean(
    (children.props as { readonly disabled?: unknown } | null | undefined)?.disabled,
  );
  const triggerNode = isDisabled ? (
    <span className="inline-flex cursor-not-allowed">{children}</span>
  ) : (
    children
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild {...triggerProps}>
        {triggerNode}
      </TooltipTrigger>
      <TooltipContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        className={contentClassName}
      >
        {content}
      </TooltipContent>
    </Tooltip>
  );
}
