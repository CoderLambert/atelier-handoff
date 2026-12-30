/**
 * @file 提供音色工作台左栏的已保存 IndexTTS 预设列表。
 * @implementation 每行展示名称、当前使用徽标与单一主操作「设为当前」，试听底声、IndexTTS 实测与删除收敛到行尾更多菜单。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { MoreHorizontal, Play, Square, Trash2, Volume2 } from 'lucide-react';
import type { VoiceTtsDiscoveryVoice } from '@shared/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import { FeedbackBanner } from '../voice-feedback';
import type { VoiceFeedback } from '../types';
import { AppTooltip } from '@components/ui/tooltip';

export interface StudioPresetListProps {
  presets: readonly VoiceTtsDiscoveryVoice[];
  activeVoice: string;
  playingKey: string | null;
  audioBusy: boolean;
  testBusy: boolean;
  activateBusy: boolean;
  feedback: VoiceFeedback | null;
  onListenPrompt: (name: string) => void;
  onTestIndexTts: (name: string) => void;
  onUsePreset: (name: string) => void;
  onRequestDelete: (name: string) => void;
}

export function StudioPresetList({
  presets,
  activeVoice,
  playingKey,
  audioBusy,
  testBusy,
  activateBusy,
  feedback,
  onListenPrompt,
  onTestIndexTts,
  onUsePreset,
  onRequestDelete,
}: StudioPresetListProps) {
  const { t } = useUiTranslation('inspector');
  return (
    <section className="voice-studio-step" aria-labelledby="voice-studio-presets-heading">
      <div>
        <h4 id="voice-studio-presets-heading" className="voice-studio-step-title">
          {t('settings.voiceStudioPresetListTitle', { count: presets.length })}
        </h4>
        <p className="voice-section-summary">{t('settings.voiceStudioPresetListHint')}</p>
      </div>

      {presets.length === 0 ? (
        <p className="m-0 text-xs text-muted-foreground">{t('settings.voiceStudioPresetEmpty')}</p>
      ) : (
        <div className="voice-preset-list">
          {presets.map((preset) => {
            const isActive = activeVoice === preset.id;
            const promptKey = `prompt:${preset.id}`;
            const testKey = `indextts:${preset.id}`;
            const promptPlaying = playingKey === promptKey;
            const testPlaying = playingKey === testKey;
            return (
              <div key={preset.id} className="voice-preset-row">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <AppTooltip content={preset.name}>
                    <span className="voice-preset-name">{preset.name}</span>
                  </AppTooltip>
                  {isActive ? (
                    <Badge variant="secondary">{t('settings.voiceStudioActivePreset')}</Badge>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!isActive ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onUsePreset(preset.id)}
                      disabled={activateBusy}
                    >
                      {t('settings.voiceStudioUsePreset')}
                    </Button>
                  ) : null}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('settings.voiceStudioMoreActions', { name: preset.id })}
                      >
                        <MoreHorizontal aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuGroup>
                        <DropdownMenuItem
                          disabled={audioBusy}
                          onSelect={() => onListenPrompt(preset.id)}
                        >
                          {promptPlaying ? (
                            <Square aria-hidden="true" />
                          ) : (
                            <Play aria-hidden="true" />
                          )}
                          {promptPlaying
                            ? t('settings.voiceStudioStop')
                            : t('settings.voiceStudioListenPrompt')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={testBusy}
                          onSelect={() => onTestIndexTts(preset.id)}
                        >
                          {testPlaying ? (
                            <Square aria-hidden="true" />
                          ) : (
                            <Volume2 aria-hidden="true" />
                          )}
                          {testPlaying
                            ? t('settings.voiceStudioStop')
                            : t('settings.voiceStudioTestIndexTts')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() => onRequestDelete(preset.id)}
                        >
                          <Trash2 aria-hidden="true" />
                          {t('settings.voiceStudioDeletePreset')}
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {feedback ? (
        <FeedbackBanner tone={feedback.ok ? 'success' : 'error'}>{feedback.text}</FeedbackBanner>
      ) : null}
    </section>
  );
}
