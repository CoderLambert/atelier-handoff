/**
 * @file 将一个完整交互会话和可见会话的实时正文装入工作区分栏。
 * @implementation 仅路由、项目和焦点匹配时展示输入区，空栏从同一项目选取会话。
 * @updated 2027-01-01T16:46:00+08:00
 */
import { useState, type ReactNode } from 'react';
import { Button } from '@components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';
import type { Snapshot } from '@/api/types';
import { SessionGridTranscript } from './content/session-grid-transcript';
import { panes } from './model/tree';
import { SessionGridPanes } from './panes';
import type { useSessionGrid } from './use-session-grid';

export function SessionGridHost({
  grid,
  loading,
  snapshot,
  children,
}: {
  grid: NonNullable<ReturnType<typeof useSessionGrid>>;
  loading: ReactNode;
  snapshot?: Snapshot;
  children: ReactNode;
}) {
  const { t } = useUiTranslation('workbench');
  const [picker, setPicker] = useState<string>();
  const { layout, dispatch, sessions, sessionId, ctx, bootstrap } = grid;

  const match =
    !snapshot ||
    (snapshot.session.id === sessionId && snapshot.session.projectId === ctx.projectId);
  return (
    <>
      <SessionGridPanes
        layout={layout}
        draftActive={!sessionId}
        dispatch={dispatch}
        onSelectSession={setPicker}
        onInsufficientSpaceChange={grid.insufficient}
        tabLabel={(id) =>
          ctx.sessionAccess(id) === 'available'
            ? sessions.get(id)?.title || t('tab.newSession')
            : t('loading')
        }
        renderContent={({ active }, focused) => {
          if (!active && focused && !sessionId) return children;
          if (!active || ctx.sessionAccess(active) !== 'available') return loading;
          if (focused) return active === sessionId && match ? children : loading;
          return (
            <SessionGridTranscript
              key={active}
              bootstrap={bootstrap}
              projectId={ctx.projectId}
              sessionId={active}
              loading={loading}
            />
          );
        }}
      />
      <Dialog
        open={Boolean(picker)}
        onOpenChange={(open) => {
          if (!open) setPicker(undefined);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>{t('grid.select')}</DialogTitle>
          <div className="flex max-h-[60vh] flex-col overflow-y-auto">
            {picker &&
              [...sessions.values()]
                .filter((s) => ctx.sessionAccess(s.id) === 'available')
                .map((s) => (
                  <Button
                    key={s.id}
                    variant="ghost"
                    className="shrink-0 justify-start"
                    onClick={() => {
                      const owner = panes(layout.root).find((p) => p.tabs.includes(s.id));
                      dispatch({
                        type: owner && owner.id !== picker ? 'move' : 'open',
                        paneId: picker,
                        sessionId: s.id,
                      });
                      setPicker(undefined);
                    }}
                  >
                    <span className="truncate">{s.title || t('tab.newSession')}</span>
                  </Button>
                ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
