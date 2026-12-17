/**
 * @file 提供宿主与插件共享的通用 Toast 状态存储与轻量浮层视图。
 * @implementation 通过独立外部存储提供引用稳定的快照供 useSyncExternalStore 订阅，支持 info/success/warning/error 语调、自动消失、手动关闭与可选详情弹窗。
 * @updated 2026-12-17T14:30:00+08:00
 */
import { useState, useSyncExternalStore } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { Button } from './button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './dialog';
import { cn } from './utils';

export type HostToastTone = 'info' | 'success' | 'warning' | 'error';

export interface HostToastInput {
  readonly message: string;
  readonly tone?: HostToastTone;
  readonly detail?: string;
  readonly durationMs?: number;
  readonly sourcePluginId?: string;
}

export interface HostToastItem {
  readonly id: string;
  readonly message: string;
  readonly tone: HostToastTone;
  readonly detail?: string;
  readonly sourcePluginId?: string;
}

const EMPTY_TOASTS: readonly HostToastItem[] = Object.freeze([]);
const DEFAULT_DURATION_MS = 4000;
const MAX_TOASTS = 8;

export class HostToastStore {
  private items: readonly HostToastItem[] = EMPTY_TOASTS;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();
  private seq = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): readonly HostToastItem[] => this.items;

  show(input: HostToastInput): () => void {
    const message = input.message.trim();
    if (!message) return () => {};
    const id = `toast-${++this.seq}`;
    const tone: HostToastTone = input.tone ?? 'info';
    const nextItem: HostToastItem = Object.freeze({
      id,
      message,
      tone,
      ...(input.detail ? { detail: input.detail } : {}),
      ...(input.sourcePluginId ? { sourcePluginId: input.sourcePluginId } : {}),
    });

    const trimmed =
      this.items.length >= MAX_TOASTS
        ? this.items.slice(this.items.length - MAX_TOASTS + 1)
        : this.items;
    this.items = Object.freeze([...trimmed, nextItem]);
    this.notify();

    const duration =
      input.durationMs !== undefined
        ? input.durationMs
        : tone === 'error'
          ? 0
          : DEFAULT_DURATION_MS;
    if (duration > 0) {
      const timer = setTimeout(() => {
        this.dismiss(id);
      }, duration);
      this.timers.set(id, timer);
    }

    return () => {
      this.dismiss(id);
    };
  }

  dismiss(id: string): void {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    const next = this.items.filter((item) => item.id !== id);
    if (next.length === this.items.length) return;
    this.items = next.length === 0 ? EMPTY_TOASTS : Object.freeze(next);
    this.notify();
  }

  dismissByPlugin(pluginId: string): void {
    const removedIds = this.items
      .filter((item) => item.sourcePluginId === pluginId)
      .map((item) => item.id);
    if (removedIds.length === 0) return;
    for (const id of removedIds) {
      const timer = this.timers.get(id);
      if (timer) {
        clearTimeout(timer);
        this.timers.delete(id);
      }
    }
    const next = this.items.filter((item) => item.sourcePluginId !== pluginId);
    this.items = next.length === 0 ? EMPTY_TOASTS : Object.freeze(next);
    this.notify();
  }

  clear(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    if (this.items.length === 0) return;
    this.items = EMPTY_TOASTS;
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* Isolate subscriber errors. */
      }
    }
  }
}

export const hostToastStore = new HostToastStore();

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
  const [activeDetail, setActiveDetail] = useState<{ message: string; detail: string } | null>(
    null,
  );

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
                      setActiveDetail({ message: toast.message, detail: toast.detail ?? '' })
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
          if (!open) setActiveDetail(null);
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
