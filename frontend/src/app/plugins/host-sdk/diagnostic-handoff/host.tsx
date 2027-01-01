/**
 * @file 在工作台按需挂载单个诊断预览。
 * @implementation 只订阅交接意图，确认后按持久回执定位会话或消息，关闭时清除本地引用。
 * @updated 2027-01-01T03:23:00+08:00
 */
import { lazy, Suspense, useSyncExternalStore } from 'react';
import { workbenchNavigationStore } from '@/app/plugins/workbench/workbench-navigation-store';
import { subscribeDiagnostic, currentDiagnostic, closeDiagnostic } from './store';

const Preview = lazy(() => import('./preview'));
export function DiagnosticHost({
  nav,
}: {
  nav: { openSession(id: string): void; openMessage(id: string, message: string): void };
}) {
  const preview = useSyncExternalStore(subscribeDiagnostic, currentDiagnostic);
  if (!preview) return null;
  return (
    <Suspense fallback={null}>
      <Preview
        key={preview.eventId}
        preview={preview}
        close={() => closeDiagnostic(preview)}
        open={(id, message) => {
          closeDiagnostic(preview);
          workbenchNavigationStore.returnToChat();
          if (message) nav.openMessage(id, message);
          else nav.openSession(id);
        }}
      />
    </Suspense>
  );
}
