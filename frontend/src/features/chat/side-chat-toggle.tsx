/**
 * @file 主输入框底部的侧边对话入口。
 * @implementation 使用语义化的右侧面板展开/收起图标反映侧边对话打开状态，并保持焦点回落。
 * @updated 2026-12-03T01:22:00-06:00
 */
import type { Ref } from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export interface SideChatToggleProps {
  pressed: boolean;
  disabled: boolean;
  triggerRef: Ref<HTMLButtonElement>;
  onToggle: () => void;
}

export function SideChatToggle({ pressed, disabled, triggerRef, onToggle }: SideChatToggleProps) {
  const { t } = useUiTranslation('chat');
  return (
    <AppTooltip content={t('sideChat.title')} side="top">
      <Button
        ref={triggerRef}
        type="button"
        variant={pressed ? 'secondary' : 'ghost'}
        size="icon-xs"
        className="composer-action-btn"
        aria-label={t('sideChat.title')}

        aria-pressed={pressed}
        disabled={disabled}
        onClick={onToggle}
      >
        {pressed ? <PanelRightClose aria-hidden="true" /> : <PanelRightOpen aria-hidden="true" />}
      </Button>
    </AppTooltip>
  );
}
