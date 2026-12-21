/**
 * @file 宿主共享可编辑代码编辑器原语（React.lazy 动态懒加载外壳）。
 * @implementation 隔离原版 Monaco 体积，确保冷启动主包与工作区 chunk 零静态引入，仅在真正渲染源码编辑器时按需加载本地 Monaco chunk。
 * @updated 2026-12-20T17:16:00-08:00
 */
import { lazy, Suspense } from 'react';
import type { AtelierHostCodeEditorProps } from '@shared/plugins';
import { useUiTranslation } from '@/i18n';

const LazyCodeEditorMonaco = lazy(() => import('./code-editor-monaco'));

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
