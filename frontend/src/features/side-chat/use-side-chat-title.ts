/**
 * @file 生成侧聊在当前语言下的展示标题。
 * @implementation 保留真实标题，未命名侧聊使用本地化创建时间。
 * @updated 2026-11-30T00:32+08:00
 */
import { useMemo } from 'react';
import type { SideChatInfo } from '@shared/sessions/side-chat';
import { useUiTranslation } from '@/i18n';

export function useSideChatTitle() {
  const { locale, t } = useUiTranslation('chat');
  return useMemo(() => {
    const formatDate = new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    return ({ createdAt, title }: Pick<SideChatInfo, 'createdAt' | 'title'>): string => {
      // Preserve a real title. The service uses this default until the session gets its own title.
      if (title && title !== '侧聊') return title;
      const date = new Date(createdAt);
      return Number.isNaN(date.getTime())
        ? t('sideChat.title')
        : t('sideChat.untitled', { date: formatDate.format(date) });
    };
  }, [locale, t]);
}
