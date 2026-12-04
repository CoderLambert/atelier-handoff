/**
 * @file 渲染工作台的会话 Markdown。
 * @implementation 复用流式渲染组件，应用聊天样式并转发链接打开及桌面回退剪贴板写入入口。
 * @updated 2026-12-04T23:45:00+08:00
 */
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';
import { Markdown as RichMarkdown, type MarkdownProps } from '@atelier/markdown';
import '@atelier/markdown/style.css';

export function Markdown({
  text,
  streaming,
  onLinkClick,
}: Pick<MarkdownProps, 'text' | 'streaming' | 'onLinkClick'>) {
  const { locale } = useUiTranslation('chat');
  return (
    <RichMarkdown
      locale={locale}
      text={text}
      streaming={streaming}
      onLinkClick={onLinkClick}
      onCopyText={writeClipboardText}
      className="markdown-body chat-markdown"
    />
  );
}
