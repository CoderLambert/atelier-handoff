/**
 * @file 构建语音识别（STT）「复用模型提供商」下拉的纯函数。
 * @implementation 服务端 listVoiceSttProviders 已按协议与密钥过滤，前端只负责按当前 STT 协议收窄选项并识别失效的历史绑定，不复制厂商能力判断。
 * @updated 2026-12-03T23:50:00+08:00
 */
import type { VoiceSttProviderEntry } from '@/api/types';
import type { VoiceSttProtocol } from '@shared/types';

export const CUSTOM_STT_PROVIDER_VALUE = '__custom__';

export type VoiceSttWireProtocol = Exclude<VoiceSttProtocol, 'auto'>;

export function sttWireProtocolFor(entry: VoiceSttProviderEntry): VoiceSttWireProtocol | undefined {
  if (entry.protocol === 'google-gemini') return 'google-gemini';
  if (entry.protocol === 'openai-responses' || entry.protocol === 'openai-chat') {
    return 'openai-whisper';
  }
  return undefined;
}

export function filterVoiceSttProviders(
  entries: readonly VoiceSttProviderEntry[],
  sttProtocol: VoiceSttProtocol,
): VoiceSttProviderEntry[] {
  if (sttProtocol === 'auto') return [...entries];
  return entries.filter((entry) => sttWireProtocolFor(entry) === sttProtocol);
}

export function isStaleVoiceSttProvider(
  savedProviderId: string | undefined,
  entries: readonly VoiceSttProviderEntry[],
): boolean {
  if (!savedProviderId) return false;
  return !entries.some((entry) => entry.id === savedProviderId);
}
