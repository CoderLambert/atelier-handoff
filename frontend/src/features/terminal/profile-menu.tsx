/**
 * @file 在终端标签栏提供本地 shell 与终端复用器（herdr/tmux/zellij 等）的快速选择和默认配置菜单。
 * @implementation 复用 @components/ui/popover 与 @components/ui/button；点击条目使用该 profile 新建标签，点击星标将其保存为默认终端。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useState } from 'react';
import { ChevronDown, Layers, Star, Terminal } from 'lucide-react';
import type { TerminalProfile } from '@shared/terminal/profiles';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export interface TerminalProfileMenuProps {
  readonly profiles: readonly TerminalProfile[];
  readonly defaultProfileId?: string;
  readonly disabled?: boolean;
  readonly onCreateWithProfile: (profileId: string) => void;
  readonly onSetDefaultProfile: (profileId: string) => void;
}

export function TerminalProfileMenu({
  profiles,
  defaultProfileId,
  disabled,
  onCreateWithProfile,
  onSetDefaultProfile,
}: TerminalProfileMenuProps) {
  const { t } = useUiTranslation('terminal');
  const [open, setOpen] = useState(false);

  if (profiles.length <= 1) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <AppTooltip content={t('profiles.open')}>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={disabled}
            aria-label={t('profiles.open')}
          >
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1.5">
        <div className="flex flex-col gap-0.5" role="list" aria-label={t('profiles.listLabel')}>
          {profiles.map((profile) => {
            const isDefault = profile.id === defaultProfileId;
            const kindLabel =
              profile.kind === 'multiplexer'
                ? t('profiles.multiplexerKind')
                : t('profiles.shellKind');
            return (
              <div
                key={profile.id}
                role="listitem"
                className="flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-accent/60"
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 min-w-0 flex-1 justify-start gap-2 px-1.5 font-normal"
                  aria-label={t('profiles.openProfile', { name: profile.label })}
                  onClick={() => {
                    setOpen(false);
                    onCreateWithProfile(profile.id);
                  }}
                >
                  {profile.kind === 'multiplexer' ? (
                    <Layers
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  ) : (
                    <Terminal
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate text-xs font-medium">{profile.label}</span>
                  <span className="ml-auto shrink-0 rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                    {kindLabel}
                  </span>
                </Button>
                <AppTooltip
                  content={
                    isDefault
                      ? t('profiles.isDefault', { name: profile.label })
                      : t('profiles.setDefault', { name: profile.label })
                  }
                >
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={
                      isDefault
                        ? t('profiles.isDefault', { name: profile.label })
                        : t('profiles.setDefault', { name: profile.label })
                    }
                    aria-pressed={isDefault}
                    onClick={() => onSetDefaultProfile(profile.id)}
                  >
                    <Star
                      className={
                        isDefault
                          ? 'size-3 fill-primary text-primary'
                          : 'size-3 text-muted-foreground'
                      }
                      aria-hidden="true"
                    />
                  </Button>
                </AppTooltip>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
