/**
 * @file 调用本地 Qwen3-TTS VoiceDesign 接口设计并生成角色音色。
 * @implementation 通过独立 mutation 提交角色描述与试听台词，返回 WAV Base64 及耗时。
 * @updated 2026-12-15T23:45:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { voiceTtsDesignResultSchema, type VoiceTtsConfig } from '@shared/types';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export interface VoiceTtsDesignPayload {
  voiceTts?: VoiceTtsConfig;
  voiceTtsSecret?: string | null;
  text: string;
  instructions: string;
  language?: string;
  seed?: number;
  saveAsPreset?: string;
  emoMode?: number;
  emoText?: string;
}

export function useDesignVoiceTts() {
  return useMutation({
    mutationKey: settingsKeys.designVoiceTts,
    retry: false,
    mutationFn: (payload: VoiceTtsDesignPayload) =>
      api('/api/config/voice-tts-design', {
        method: 'POST',
        body: payload,
        schema: voiceTtsDesignResultSchema,
      }),
  });
}
