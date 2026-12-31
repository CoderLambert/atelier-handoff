/**
 * @file 在输入工具栏选择自动记忆的停用范围、管理个人偏好和项目学习。
 * @implementation 复用宿主单选菜单，区分单轮草稿和创建时固定的会话策略，按需加载并按项目隔离偏好与学习窗口。
 * @updated 2027-01-01T01:45:00+08:00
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
const LearningDialog = lazy(() => import('./learning-dialog'));
const PersonalMemoryDialog = lazy(() => import('./personal-memory-dialog'));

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
  const [editing, setEditing] = useState<'personal' | 'learning'>();
  const ActiveDialog = editing === 'learning' ? LearningDialog : PersonalMemoryDialog;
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
              size="icon-sm"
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
              <DropdownMenuItem disabled={disabled} onSelect={() => setEditing('personal')}>
                {t('personal.title')}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={disabled} onSelect={() => setEditing('learning')}>
                {t('learning.title')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {editing && (
        <Suspense
          fallback={
            <span role="status">
              {t(editing === 'learning' ? 'learning.loading' : 'personal.loading')}
            </span>
          }
        >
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
