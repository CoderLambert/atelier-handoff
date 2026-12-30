/**
 * @file 宿主共享统一 Monaco Diff 编辑器原语（React.lazy 动态懒加载外壳与单飞空闲预加载入口）。
 * @implementation 隔离 Monaco DiffEditor 体积，确保冷启动主包零静态引入；提供幂等的 preloadCodeDiffEditorMonaco() 与 scheduleCodeDiffEditorMonacoIdlePreload() 供 Git 工作台与代码编辑工作台按需预热。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { lazy, Suspense } from 'react';
import { useUiTranslation } from '@/i18n';
import type { DirectMonacoDiffEditorProps } from './monaco/direct-monaco-diff-editor';
import { createSingleFlightPreloader } from './monaco/direct-monaco-session';

export type {
  MonacoDiffGitExtensionsConfig,
  MonacoDiffGitHunkOpsConfig,
} from './monaco/use-monaco-diff-git-extensions';

export type CodeDiffEditorProps = Omit<DirectMonacoDiffEditorProps, 'monaco'>;

/**
 * Idempotently preloads the lazy Monaco DiffEditor chunk (single-flight; retries on transient failure).
 */
export const preloadCodeDiffEditorMonaco = createSingleFlightPreloader(async () => {
  const [{ DirectMonacoDiffEditor }, { ensureMonacoConfigured }] = await Promise.all([
    import('./monaco/direct-monaco-diff-editor'),
    import('./monaco-setup'),
  ]);
  const monaco = ensureMonacoConfigured();

  function CodeDiffEditorLazyInner(props: CodeDiffEditorProps) {
    return <DirectMonacoDiffEditor {...props} monaco={monaco} />;
  }

  return { default: CodeDiffEditorLazyInner };
});

/**
 * Schedules a low-priority browser-idle preload of the Monaco DiffEditor chunk and returns a cancel handle.
 */
export function scheduleCodeDiffEditorMonacoIdlePreload(delayMs = 1500): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  let cancelled = false;
  const run = () => {
    if (cancelled) return;
    void preloadCodeDiffEditorMonaco().catch(() => undefined);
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

const LazyCodeDiffEditorMonaco = lazy(preloadCodeDiffEditorMonaco);

export function CodeDiffEditor(props: CodeDiffEditorProps) {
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
      <LazyCodeDiffEditorMonaco {...props} />
    </Suspense>
  );
}
