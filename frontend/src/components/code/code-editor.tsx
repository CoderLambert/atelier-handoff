/**
 * @file 宿主共享可编辑代码编辑器原语（React.lazy 动态懒加载外壳与单飞空闲预加载入口）。
 * @implementation 隔离原版 Monaco 体积，确保冷启动主包与工作区 chunk 零静态引入；提供幂等的 preloadCodeEditorMonaco() 供工作台空闲预热本地 Monaco chunk。
 * @updated 2026-12-28T13:33:00-08:00
 */
import { lazy, Suspense } from 'react';
import type { AtelierHostCodeEditorProps } from '@shared/plugins';
import { useUiTranslation } from '@/i18n';
import { createSingleFlightPreloader } from './monaco/direct-monaco-session';

/**
 * Idempotently preloads the lazy Monaco editor chunk (single-flight; retries on transient failure).
 */
export const preloadCodeEditorMonaco = createSingleFlightPreloader(
  () => import('./code-editor-monaco'),
);

/**
 * Schedules a low-priority browser-idle preload of the Monaco chunk and returns a cancel handle.
 */
export function scheduleCodeEditorMonacoIdlePreload(delayMs = 1200): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  let cancelled = false;
  const run = () => {
    if (cancelled) return;
    void preloadCodeEditorMonaco().catch(() => undefined);
  };
  if (typeof win.requestIdleCallback === 'function') {
    const idleId = win.requestIdleCallback(run, { timeout: delayMs });
    return () => {
      cancelled = true;
      win.cancelIdleCallback?.(idleId);
    };
  }
  const timerId = window.setTimeout(run, delayMs);
  return () => {
    cancelled = true;
    window.clearTimeout(timerId);
  };
}

const LazyCodeEditorMonaco = lazy(preloadCodeEditorMonaco);

export function CodeEditor(props: AtelierHostCodeEditorProps) {
  const { t } = useUiTranslation('plugins');
  const height = props.height ?? '100%';
  return (
    <Suspense
      fallback={
        <div
          className={props.className}
          style={{
            width: '100%',
            height: typeof height === 'number' ? `${height}px` : height,
            minHeight: '240px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--ui-background)',
            color: 'var(--ui-muted-foreground)',
            fontSize: '12px',
            fontFamily: 'var(--font-mono, ui-monospace, monospace)',
          }}
          role="status"
          aria-live="polite"
        >
          {t('code.loadingEditor')}
        </div>
      }
    >
      <LazyCodeEditorMonaco {...props} />
    </Suspense>
  );
}
