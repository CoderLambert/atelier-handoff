/**
 * @file 管理语音播报 OpenAI 兼容引擎的模型与音色目录发现。
 * @implementation 维护发现结果、动态模型/音色清单与加载状态，按配置签名记录结果并支持随引擎切换重置。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import type {
  VoiceTtsDiscoveryModel,
  VoiceTtsDiscoveryResult,
  VoiceTtsDiscoveryVoice,
} from '@shared/types';
import type { VoiceTtsProviderEntry } from '@/api/types';
import { useDiscoverVoiceTts } from '@/use-query/settings/use-discover-voice-tts';
import {
  buildVoiceTtsPayload,
  voiceTtsDraftSignature,
  type VoiceTtsDraft,
  type VoiceTtsValidationIssue,
} from './tts-draft';
import type { DiscoveryOutcome } from './tts-feedback';

export interface VoiceTtsDiscoveryRunOutcome {
  invalid?: VoiceTtsValidationIssue;
  result?: VoiceTtsDiscoveryResult;
}

export function useVoiceTtsDiscovery(providers: readonly VoiceTtsProviderEntry[]) {
  const discoverMutation = useDiscoverVoiceTts();
  const [discoveredModels, setDiscoveredModels] = useState<VoiceTtsDiscoveryModel[]>([]);
  const [discoveredVoices, setDiscoveredVoices] = useState<VoiceTtsDiscoveryVoice[]>([]);
  const [discovery, setDiscovery] = useState<DiscoveryOutcome | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function runDiscover(draftSnapshot: VoiceTtsDraft): Promise<VoiceTtsDiscoveryRunOutcome> {
    if (draftSnapshot.engine !== 'openai-compatible') return {};
    const payload = buildVoiceTtsPayload(draftSnapshot, providers);
    if (!payload.ok) return { invalid: payload.error };
    const resultSignature = voiceTtsDraftSignature(draftSnapshot);
    discoverMutation.reset();
    try {
      const result = await discoverMutation.mutateAsync({
        voiceTts: payload.voiceTts,
        ...(payload.voiceTtsSecret !== undefined ? { voiceTtsSecret: payload.voiceTtsSecret } : {}),
      });
      if (!mountedRef.current) return {};
      setDiscovery({ signature: resultSignature, result });
      if (result.ok) {
        setDiscoveredModels(result.models);
        setDiscoveredVoices(result.voices);
      }
      return { result };
    } catch (error) {
      if (!mountedRef.current) return {};
      setDiscovery({ signature: resultSignature, error });
      return {};
    }
  }

  function reset() {
    setDiscovery(null);
    setDiscoveredModels([]);
    setDiscoveredVoices([]);
  }

  return {
    discovery,
    discoveredModels,
    discoveredVoices,
    pending: discoverMutation.isPending,
    runDiscover,
    reset,
  };
}
