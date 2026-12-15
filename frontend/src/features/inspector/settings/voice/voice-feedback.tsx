/**
 * @file 提供语音设置页统一的成功、失败与提醒反馈条。
 * @implementation 使用语义色 token 与状态图标，按 role status/alert 与 aria-live 向读屏器播报结果。
 * @updated 2026-12-16T12:00:00+08:00
 */
import type { ReactNode } from 'react';
import { AlertCircle, Check, TriangleAlert } from 'lucide-react';
import { cn } from '@components/ui/utils';
import type { FeedbackTone } from './types';

const toneClasses: Record<FeedbackTone, string> = {
  success: 'border-border bg-background/60 text-foreground',
  error: 'border-destructive/40 bg-destructive/5 text-destructive',
  warning: 'border-warning/40 bg-warning-soft text-warning',
  muted: 'border-border bg-background/60 text-muted-foreground',
};

function ToneIcon({ tone }: { tone: FeedbackTone }) {
  if (tone === 'success') return <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  if (tone === 'warning' || tone === 'muted')
    return <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  return <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export function FeedbackBanner({
  tone,
  children,
  className,
}: {
  tone: FeedbackTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-md border px-3 py-2 text-xs',
        toneClasses[tone],
        className,
      )}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <span className="mt-0.5 flex shrink-0 items-center">
        <ToneIcon tone={tone} />
      </span>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}
