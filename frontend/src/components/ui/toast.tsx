/**
 * @file 提供宿主与插件共享的通用 Toast 轻量浮层与详情弹窗视图。
 * @implementation 订阅独立 toast-store.ts 的通知列表与详情状态，支持按需懒加载且在最后一条通知自动消失时保持详情弹窗打开。
 * @updated 2026-12-17T22:45:00+08:00
 */
import { useSyncExternalStore } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { Button } from './button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './dialog';
import {
  EMPTY_TOASTS,
  HostToastStore,
  hostToastStore,
  type HostToastDetail,
  type HostToastInput,
  type HostToastItem,
  type HostToastTone,
} from './toast-store';
import { cn } from './utils';

export {
  HostToastStore,
  hostToastStore,
  type HostToastDetail,
  type HostToastInput,
  type HostToastItem,
  type HostToastTone,
};

export interface HostToastViewportProps {
  readonly store?: HostToastStore;
  readonly closeLabel: string;
  readonly viewDetailsLabel: string;
  readonly detailsTitle: string;
}

function ToastIcon({ tone }: { readonly tone: HostToastTone }) {
  if (tone === 'error') {
    return <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />;
  }
  if (tone === 'warning') {
    return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />;
  }
  if (tone === 'success') {
    return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />;
  }
  return <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />;
}

export function HostToastViewport({
  store = hostToastStore,
  closeLabel,
  viewDetailsLabel,
  detailsTitle,
}: HostToastViewportProps) {
  const toasts = useSyncExternalStore(store.subscribe, store.getSnapshot, () => EMPTY_TOASTS);
  const activeDetail = useSyncExternalStore(store.subscribe, store.getActiveDetail, () => null);

  if (toasts.length === 0 && !activeDetail) return null;

  return (
    <>
      {toasts.length > 0 ? (
        <div
          className="pointer-events-none fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              data-plugin-id={toast.sourcePluginId}
              className={cn(
                'pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-lg',
                toast.tone === 'error'
                  ? 'border-destructive/40'
                  : toast.tone === 'warning'
                    ? 'border-warning/40'
                    : 'border-border',
              )}
              role={toast.tone === 'error' ? 'alert' : 'status'}
            >
              <ToastIcon tone={toast.tone} />
              <div className="min-w-0 flex-1">
                <p className="font-medium leading-snug break-words">{toast.message}</p>
                {toast.detail ? (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="mt-1 h-auto p-0 text-[11px] underline"
                    onClick={() =>
                      store.openDetail({
                        message: toast.message,
                        detail: toast.detail ?? '',
                        ...(toast.sourcePluginId ? { sourcePluginId: toast.sourcePluginId } : {}),
                      })
                    }
                  >
                    {viewDetailsLabel}
                  </Button>
                ) : null}
              </div>
              <button
                type="button"
                className="shrink-0 p-0.5 text-muted-foreground hover:text-foreground"
                onClick={() => store.dismiss(toast.id)}
                aria-label={closeLabel}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <Dialog
        open={Boolean(activeDetail)}
        onOpenChange={(open) => {
          if (!open) store.closeDetail();
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{detailsTitle}</DialogTitle>
            <DialogDescription>{activeDetail?.message}</DialogDescription>
          </DialogHeader>
          <pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap break-all">
            {activeDetail?.detail}
          </pre>
        </DialogContent>
      </Dialog>
    </>
  );
}
