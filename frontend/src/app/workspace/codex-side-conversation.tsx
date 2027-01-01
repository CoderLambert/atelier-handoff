/**
 * @file 在父会话右侧挂载可独立发送和转正的 Codex 旁问。
 * @implementation 临时分屏独立于工作台布局，父输入器持续挂载，使用会话聚焦信号在两侧降落。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { useRef, useState, type ComponentProps } from 'react';
import { Button } from '@components/ui/button';
import { SessionControlsProvider } from '@components/session-controls/session-control-slot';
import { useUiTranslation } from '@/i18n';
import { usePromoteCodexSide } from '@/use-query/interop/use-promote-codex-side';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import { applyDraftIfRevisionCurrent, getDraftRevision, readDraft } from '../drafts';
import SessionChat from '../session/chat';
import { actions, useAppDispatch } from '../store';
import './codex-side-conversation.css';

type Props = ComponentProps<typeof SessionChat>;

export default function CodexSideConversation(props: Props) {
  const { t } = useUiTranslation('interop');
  const dispatch = useAppDispatch();
  const [side, setSide] = useState<{ id: string; question?: string }>();
  const unconsumed = useRef<object | undefined>(undefined);
  const detail = useSessionSnapshot(side?.id);
  const promotion = usePromoteCodexSide();
  const parent = props.snapshot.session;
  const child = detail.data;
  const childOrigin = child?.session.draft.codexOrigin;
  const focus = (sessionId: string) =>
    dispatch(actions.requestComposerFocus({ sessionId, caretToEnd: true }));
  const closeSide = () => {
    unconsumed.current = undefined;
    setSide(undefined);
    focus(parent.id);
  };

  return (
    <div className="codex-conversation">
      <div className="codex-conversation-parent" data-codex-parent>
        <SessionChat
          {...props}
          codexSide={{
            onOpenCodexSide: (id, draft, question) => {
              if (promotion.isPending) return false;
              if (question) {
                const local = readDraft(id, draft);
                if (
                  local.mode !== 'readonly' ||
                  local.codexAccess !== 'read-only' ||
                  local.messageQuotes?.length ||
                  (local.text && local.text !== question)
                )
                  return false;
                applyDraftIfRevisionCurrent(id, getDraftRevision(id), draft);
              }
              const opened = { id, question };
              unconsumed.current = opened;
              promotion.reset();
              setSide(opened);
              focus(id);
              return true;
            },
          }}
        />
      </div>
      {side && (
        <section className="codex-side-pane" aria-label={t('sidePane')}>
          <header className="codex-side-pane-header">
            <h2>{t('sidePane')}</h2>
            <Button
              size="xs"
              variant="outline"
              disabled={!child || !props.onOpenSession || promotion.isPending}
              onClick={() => {
                unconsumed.current = undefined;
                promotion.mutate(side.id, { onSuccess: props.onOpenSession });
              }}
            >
              {t('sidePanePromote')}
            </Button>
            <Button size="xs" variant="ghost" onClick={closeSide} disabled={promotion.isPending}>
              {t('sidePaneClose')}
            </Button>
          </header>
          <p className="codex-side-pane-note">{t('sidePaneContext')}</p>
          {promotion.isError && <p role="alert">{t('sidePanePromoteFailed')}</p>}
          {child &&
          child.session.id === side.id &&
          childOrigin?.pane &&
          childOrigin.sessionId === parent.id &&
          child.session.projectId === parent.projectId &&
          child.session.engine === 'codex' ? (
            <SessionControlsProvider enabled={false} docked={false}>
              <SessionChat
                key={side.id}
                snapshot={child}
                defaultModel={props.defaultModel}
                onSent={props.onSent}
                onError={props.onError}
                onOpenLink={props.onOpenLink}
                onOpenSession={props.onOpenSession}
                codexSide={{
                  codexSideQuestion: side.question
                    ? {
                        text: side.question,
                        consume: () => {
                          if (unconsumed.current !== side) return false;
                          unconsumed.current = undefined;
                          return true;
                        },
                      }
                    : undefined,
                }}
              />
            </SessionControlsProvider>
          ) : (
            <p role={detail.isError ? 'alert' : 'status'}>
              {t(detail.isError ? 'sidePaneFailed' : 'sidePaneLoading')}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
