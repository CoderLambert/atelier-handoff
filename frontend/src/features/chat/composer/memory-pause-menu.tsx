/**
 * @file 在输入工具栏选择自动记忆的停用范围、管理个人偏好、项目学习、任务经验、知识整理和历史回忆。
 * @implementation 复用宿主单选菜单，区分单轮草稿和创建时固定的会话策略，按需加载记忆工具窗口并在切换项目时清理。
 * @updated 2027-01-01T17:58:00+08:00
 */
import { lazy, Suspense, useRef, useState } from 'react';
import { BookX, BrainCog } from 'lucide-react';
import type { Draft } from '@shared/types';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

const dialogs = {
  personal: lazy(() => import('./personal-memory-dialog')),
  learning: lazy(() => import('./learning-dialog')),
  experience: lazy(() => import('./experience-dialog')),
  curator: lazy(() => import('./curator-dialog')),
  history: lazy(() => import('./memory-history-dialog')),
};
const entries = ['personal', 'learning', 'experience', 'curator', 'history'] as const;

interface MemoryPauseMenuProps {
  projectId: string;
  value?: Draft['memoryPause'];
  disabled: boolean;
  sessionDisabled?: boolean;
  newSession: boolean;
  onChange: (value: Draft['memoryPause']) => void;
}

export function MemoryPauseMenu(props: MemoryPauseMenuProps) {
  return <ProjectMemoryMenu key={props.projectId} {...props} />;
}

function ProjectMemoryMenu({
  projectId,
  value,
  disabled,
  sessionDisabled,
  newSession,
  onChange,
}: MemoryPauseMenuProps) {
  const [editing, setEditing] = useState<keyof typeof dialogs>();
  const ActiveDialog = editing && dialogs[editing];
  const trigger = useRef<HTMLButtonElement>(null);
  const { t } = useUiTranslation('chat');
  const scope =
    sessionDisabled || (newSession && value === 'session') ? 'session' : value ? 'turn' : 'default';
  const label = t(
    scope === 'session'
      ? 'composer.memorySessionOff'
      : scope === 'turn'
        ? 'composer.memoryTurnOff'
        : 'composer.memoryMenu',
  );
  return (
    <>
      <DropdownMenu>
        <AppTooltip content={label}>
          <DropdownMenuTrigger asChild>
            <Button
              ref={trigger}
              type="button"
              variant="ghost"
              size="icon-xs"
              className="composer-action-btn"
              aria-label={label}
              disabled={disabled}
            >
              {scope === 'default' ? <BrainCog aria-hidden="true" /> : <BookX aria-hidden="true" />}
            </Button>
          </DropdownMenuTrigger>
        </AppTooltip>
        <DropdownMenuContent
          onCloseAutoFocus={(event) => {
            if (editing) event.preventDefault();
          }}
          side="top"
          align="start"
          className="max-w-72"
        >
          <DropdownMenuLabel>
            {sessionDisabled ? t('composer.memorySessionOff') : t('composer.memoryMenu')}
          </DropdownMenuLabel>
          {!sessionDisabled && (
            <>
              <DropdownMenuRadioGroup
                value={scope}
                onValueChange={(choice) => {
                  if (disabled) return;
                  if (choice === 'default') onChange(undefined);
                  if (choice === 'turn' || (newSession && choice === 'session')) onChange(choice);
                }}
              >
                <DropdownMenuRadioItem value="default">
                  {t('composer.memoryDefault')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="turn">
                  {t('composer.memoryTurn')}
                </DropdownMenuRadioItem>
                {newSession && (
                  <DropdownMenuRadioItem value="session">
                    {t('composer.memorySession')}
                  </DropdownMenuRadioItem>
                )}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
            </>
          )}
          <p className="px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
            {t('composer.memoryBoundary')}
          </p>
          {projectId && (
            <>
              <DropdownMenuSeparator />
              {entries.map((entry) => (
                <DropdownMenuItem
                  key={entry}
                  disabled={disabled}
                  onSelect={() => setEditing(entry)}
                >
                  {t(`${entry}.title`)}
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {editing && ActiveDialog && (
        <Suspense fallback={<span role="status">{t(`${editing}.loading`)}</span>}>
          <ActiveDialog
            projectId={projectId}
            onClose={() => setEditing(undefined)}
            onRestoreFocus={() => trigger.current?.focus()}
          />
        </Suspense>
      )}
    </>
  );
}
