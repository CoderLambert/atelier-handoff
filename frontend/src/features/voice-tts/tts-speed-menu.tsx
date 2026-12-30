/**
 * @file 提供语音播报迷你控制条的倍速下拉菜单控件。
 * @implementation 基于 Radix DropdownMenu 单选列表展示全部预设倍速档位，当前项显示勾选状态，支持键盘导航与 Esc 关闭归还焦点。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { ChevronDown } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import { TTS_SPEED_STEPS, voiceTtsPlayer } from './tts-player';
import { AppTooltip } from '@components/ui/tooltip';

export function formatTtsSpeedNumber(speed: number): string {
  return speed.toFixed(2).replace(/\.00$/u, '').replace(/0$/u, '');
}

function resolveSpeedStepValue(speed: number): string {
  const matched = TTS_SPEED_STEPS.find((step) => Math.abs(step - speed) < 0.05);
  return String(matched ?? 1);
}

export function TtsSpeedMenu({
  speed,
  disabled = false,
  onSelectSpeed = (nextSpeed) => voiceTtsPlayer.setSpeed(nextSpeed),
}: {
  speed: number;
  disabled?: boolean;
  onSelectSpeed?: (speed: number) => void;
}) {
  const { t } = useUiTranslation('chat');
  const speedText = t('voiceTts.speedOption', { speed: formatTtsSpeedNumber(speed) });
  const triggerLabel = t('voiceTts.speedCurrent', { speed: speedText });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <AppTooltip content={t('voiceTts.speed')}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            className="tts-mini-bar__speed tabular-nums"
            aria-haspopup="menu"
            aria-label={triggerLabel}
          >
            <span>{speedText}</span>
            <ChevronDown data-icon="inline-end" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={6}
        className="tts-mini-bar__menu min-w-28"
      >
        <DropdownMenuRadioGroup
          value={resolveSpeedStepValue(speed)}
          onValueChange={(value) => {
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
              onSelectSpeed(parsed);
            }
          }}
        >
          {TTS_SPEED_STEPS.map((step) => (
            <DropdownMenuRadioItem key={step} value={String(step)} className="tabular-nums">
              {t('voiceTts.speedOption', { speed: formatTtsSpeedNumber(step) })}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
