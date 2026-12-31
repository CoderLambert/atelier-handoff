/**
 * @file 在紧凑 Git 历史工具栏打开完整的分支、工作树和标签导航。
 * @implementation 使用宿主 Popover 复用侧栏，保留传送到 body 的右键菜单及二次确认。
 * @updated 2027-01-01T00:49:00+08:00
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { GitFork } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

export function CompactBranchPicker({
  branchName,
  open,
  onOpenChange,
  children,
}: {
  branchName?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const { t } = useUiTranslation('git');
  const trigger = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = trigger.current;
    if (!open || !el) return;
    const resize = new ResizeObserver(() => {
      if (!el.getClientRects().length) onOpenChange(false);
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [open, onOpenChange]);
  const label = t('history.selectBranch');
  return (
    <span className="git-compact-branch-bar" ref={trigger}>
      <Popover open={open} onOpenChange={onOpenChange}>
        <AppTooltip content={branchName ? label + ' · ' + branchName : label}>
          <PopoverTrigger asChild>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={label}>
              <GitFork aria-hidden="true" />
            </Button>
          </PopoverTrigger>
        </AppTooltip>
        <PopoverContent
          side="bottom"
          align="start"
          className="git-compact-branches p-0"
          aria-label={label}
          onInteractOutside={(event) => {
            const target = event.target;
            if (
              target instanceof Element &&
              target.closest(
                '.git-context-menu, [role="dialog"]:not(.git-board), [role="alertdialog"]',
              )
            )
              event.preventDefault();
          }}
        >
          {children}
        </PopoverContent>
      </Popover>
    </span>
  );
}
