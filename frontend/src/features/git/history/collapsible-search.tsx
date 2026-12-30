/**
 * @file 提供 Git 分支和提交历史共用的原位折叠搜索控件。
 * @implementation 查询值由调用方控制；展开聚焦输入，关闭清空查询并归还焦点。
 * @updated 2026-12-04T06:33:00Z
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export function GitCollapsibleSearch({
  label,
  value,
  onValueChange,
}: {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
}) {
  const { t } = useUiTranslation('git');
  const [expanded, setExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  useLayoutEffect(() => {
    if (expanded) {
      inputRef.current?.focus({ preventScroll: true });
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      triggerRef.current?.focus({ preventScroll: true });
    }
  }, [expanded]);

  const closeSearch = () => {
    restoreFocus.current = true;
    setExpanded(false);
    onValueChange('');
  };

  return (
    <div
      role="search"
      className="git-collapsible-search"
      data-expanded={expanded}
      onKeyDown={(event) => {
        if (expanded && event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          closeSearch();
        }
      }}
    >
      {expanded ? (
        <>
          <Input
            ref={inputRef}
            type="text"
            className="h-(--ui-size-sm)"
            aria-label={label}
            placeholder={label}
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
          />
          <AppTooltip content={t('diff.searchClose')} side="top">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('diff.searchClose')}

              onClick={closeSearch}
            >
              <X aria-hidden="true" />
            </Button>
          </AppTooltip>
        </>
      ) : (
        <AppTooltip content={label} side="top">
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-expanded={false}
            aria-label={label}

            onClick={() => setExpanded(true)}
          >
            <Search aria-hidden="true" />
          </Button>
        </AppTooltip>
      )}
    </div>
  );
}
