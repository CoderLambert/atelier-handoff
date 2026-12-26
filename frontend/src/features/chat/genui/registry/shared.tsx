/**
 * @file GenUI 注册表共享样式映射、插槽解析与代码复制按钮。
 * @implementation 供布局、展示与表单组件复用的变体映射常量、插槽回退辅助函数及剪贴板按钮。
 * @updated 2026-12-26T06:23:00-08:00
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import type { BadgeProps } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';

export function mapBadgeVariant(
  variant?: 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'danger',
): BadgeProps['variant'] {
  if (variant === 'danger') return 'destructive';
  return variant ?? 'secondary';
}

export function mapButtonVariant(
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger',
): 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' {
  switch (variant) {
    case 'primary':
      return 'default';
    case 'danger':
      return 'destructive';
    case 'secondary':
    case 'outline':
    case 'ghost':
      return variant;
    default:
      return 'outline';
  }
}

export const GAP_CLASSES = {
  xs: 'gap-1.5',
  sm: 'gap-2.5',
  md: 'gap-3.5',
  lg: 'gap-5',
} as const;

export const GRID_COLUMNS = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
} as const;

export const TONE_TEXT = {
  default: 'text-foreground',
  muted: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-destructive',
} as const;

export function resolveSlotContent(
  children: ReactNode,
  slots?: Record<string, ReactNode | ReactNode[] | undefined>,
): ReactNode {
  return (Array.isArray(children) ? children.length > 0 : Boolean(children))
    ? children
    : slots?.default;
}

export function CopyCodeButton({ code }: { code: string }) {
  const { t } = useUiTranslation('chat');
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="genui-code-copy"
      onClick={() => {
        void writeClipboardText(code).then(
          () => {
            setCopied(true);
            if (timerRef.current !== null && typeof window !== 'undefined') {
              window.clearTimeout(timerRef.current);
            }
            if (typeof window !== 'undefined') {
              timerRef.current = window.setTimeout(() => {
                setCopied(false);
                timerRef.current = null;
              }, 1600);
            }
          },
          () => undefined,
        );
      }}
    >
      {copied ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
      <span>{copied ? t('genui.copiedCode') : t('genui.copyCode')}</span>
    </Button>
  );
}
