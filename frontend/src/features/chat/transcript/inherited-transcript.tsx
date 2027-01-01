/**
 * @file 展示分叉会话继承内容的来源与只读消息。
 * @implementation 在旧会话和按行虚拟化视图之间共享标记、时间格式及链接动作。
 * @updated 2027-01-01T14:20:00+08:00
 */
import type { ReactNode } from 'react';
import type { Snapshot } from '@/api/types';
import { useUiTranslation } from '@/i18n';
import { MessageContinuation } from './message-continuation';
import { Markdown } from '../markdown';
import { formatMessageTime } from './turn-parts';
import type { TurnActions } from './turns';

export function InheritedTranscript({
  sourceTitle,
  children,
}: {
  sourceTitle?: string;
  children?: ReactNode;
}) {
  const { t } = useUiTranslation('chat');
  return (
    <section className="inherited-messages" aria-label={t('conversation.inheritedLabel')}>
      <header>
        <h3>{t('conversation.inheritedTitle')}</h3>
        <p>
          {t('conversation.inheritedDescription', {
            title: sourceTitle ?? t('conversation.sourceSession'),
          })}
        </p>
      </header>
      {children}
    </section>
  );
}

export function InheritedTranscriptMessage({
  message,
  timeFormat,
  onLinkClick,
}: {
  message: NonNullable<Snapshot['inheritedMessages']>[number];
  timeFormat: Intl.DateTimeFormat;
  onLinkClick?: TurnActions['onLinkClick'];
}) {
  const { t } = useUiTranslation('chat');
  const { t: tNavigation } = useUiTranslation('navigation');
  return (
    <article className="inherited-message" data-message-id={message.id}>
      <div className="message-meta">
        <strong>
          {message.role === 'assistant' ? tNavigation('brand.name') : t('conversation.you')}
        </strong>
        <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt, timeFormat)}</time>
      </div>
      {message.role === 'assistant' ? (
        <Markdown text={message.text} onLinkClick={onLinkClick} />
      ) : (
        <div className="message-text">{message.text}</div>
      )}
      <MessageContinuation message={message} />
    </article>
  );
}
