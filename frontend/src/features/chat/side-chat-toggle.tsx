/**
 * @file 主输入框底部的侧边对话入口。
 * @implementation 反映工作区面板打开状态，把键盘焦点交还给同一个按钮。
 * @updated 2026-11-30T01:15:00+08:00
 */
import type { Ref } from 'react';
import { MessagesSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';

export interface SideChatToggleProps {
  pressed: boolean;
  disabled: boolean;
  triggerRef: Ref<HTMLButtonElement>;
  onToggle: () => void;
}

export function SideChatToggle({ pressed, disabled, triggerRef, onToggle }: SideChatToggleProps) {
  const { t } = useUiTranslation('chat');
  return (
    <Button
      ref={triggerRef}
      type="button"
      variant={pressed ? 'secondary' : 'ghost'}
      size="icon-xs"
      className="composer-action-btn"
      aria-label={t('sideChat.title')}
      title={t('sideChat.title')}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onToggle}
    >
      <MessagesSquare aria-hidden="true" />
    </Button>
  );
}
