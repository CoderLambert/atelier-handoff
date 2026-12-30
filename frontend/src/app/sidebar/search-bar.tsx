/**
 * @file 渲染侧栏展开态原位会话搜索框与单按钮清空/关闭操作。
 * @implementation 屏蔽浏览器原生搜索清除图标，使用框内统一清空/关闭按钮（有内容先清空并保持聚焦，空内容关闭）与 IME 安全 Esc 关闭逻辑。
 * @updated 2026-12-02T03:55:00-06:00
 */
import { memo, useId, type RefObject } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export const SidebarSearchBar = memo(function SidebarSearchBar({
  inputRef,
  value,
  onChange,
  onClose,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
}) {
  const { t } = useUiTranslation('navigation');
  const inputId = useId();
  const hasValue = value.length > 0;
  const actionLabel = hasValue ? t('sidebar.clearSearch') : t('sidebar.closeSearch');

  return (
    <div className="sidebar-search">
      <label htmlFor={inputId} className="sr-only">
        {t('sidebar.search')}
      </label>
      <Search className="sidebar-search-icon" aria-hidden="true" />
      <Input
        id={inputId}
        ref={inputRef}
        className="sidebar-search-input w-full"
        type="search"
        placeholder={t('sidebar.searchPlaceholder')}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      />
      <AppTooltip content={actionLabel} side="bottom">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="sidebar-search-action"
          aria-label={actionLabel}

          onClick={() => {
            if (hasValue) {
              onChange('');
              inputRef.current?.focus();
              return;
            }
            onClose();
          }}
        >
          <X aria-hidden="true" />
        </Button>
      </AppTooltip>
    </div>
  );
});
