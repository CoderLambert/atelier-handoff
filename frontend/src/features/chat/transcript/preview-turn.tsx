/**
 * @file 在非焦点分栏展示会话正文与工具动态。
 * @implementation 复用时间线的行顺序与分页，只显示正文和工具名称，聚焦后由完整会话承载交互。
 * @updated 2027-01-01T16:56:00+08:00
 */
import type { ReactNode } from 'react';
import { TranscriptNoticeRow } from './ordered-run';
import { useUiTranslation } from '@/i18n';
import type { OrderedRunWindow } from './ordered-run';
import type { LegacyTurn, OrderedTurn } from './turns';

export function PreviewTurn({
  turn,
  window,
}: {
  turn: OrderedTurn | LegacyTurn;
  window?: OrderedRunWindow;
}) {
  const { t } = useUiTranslation('chat');
  if (!window && turn.kind === 'ordered')
    return (
      <>
        {turn.slice.messages.map((message) => (
          <div
            key={message.id}
            data-message-id={message.id}
            className="py-2 whitespace-pre-wrap wrap-anywhere"
          >
            {message.text}
          </div>
        ))}
      </>
    );
  const row = window?.row;
  if (row?.kind === 'notice') return <TranscriptNoticeRow notice={row.notice} />;
  if (window?.kind === 'tail' && turn.slice.permissions.some((p) => p.status === 'pending'))
    return (
      <p role="status" className="py-1 text-sm font-medium">
        {t('preview.approval')}
      </p>
    );
  if (row?.kind === 'tool' || row?.kind === 'ui') {
    const tools = row.kind === 'ui' ? [row.tool] : row.tools;
    return (
      <div className="truncate py-1 text-xs text-muted-foreground">
        {t('activity.calls', { count: tools.length })} · {tools.map((tool) => tool.name).join(', ')}
      </div>
    );
  }
  const message =
    turn.kind === 'legacy'
      ? turn.message
      : row?.kind === 'text' || row?.kind === 'user'
        ? row.message
        : undefined;
  const text = row?.kind === 'text' || row?.kind === 'user' ? row.text : message?.text;
  if (!message || !text) return <div className="h-1" />;
  return (
    <div
      data-message-id={message.id}
      className={
        message.role === 'user'
          ? 'ms-auto w-fit max-w-full rounded-md bg-muted p-2 whitespace-pre-wrap wrap-anywhere'
          : 'py-2 whitespace-pre-wrap wrap-anywhere'
      }
    >
      {text}
    </div>
  );
}

export function ConversationPreviewBoundary({
  preview,
  children,
}: {
  preview?: boolean;
  children: ReactNode;
}) {
  return preview ? (
    <fieldset className="contents" disabled>
      {children}
    </fieldset>
  ) : (
    children
  );
}
