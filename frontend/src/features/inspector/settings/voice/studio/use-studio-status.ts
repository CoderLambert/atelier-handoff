/**
 * @file 管理角色音色工作台的双模型与显存状态发现。
 * @implementation 在本地语音网关基地址变化时刷新状态，返回发现结果、刷新动作与错误文本。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import type { VoiceTtsConfig, VoiceTtsDiscoveryResult } from '@shared/types';
import { useDiscoverVoiceTts } from '@/use-query/settings/use-discover-voice-tts';
import { errorMessage } from '@features/inspector/shared';

export interface UseStudioStatusInput {
  studioBaseUrl: string;
  studioVoiceTtsConfig: VoiceTtsConfig;
}

export function useStudioStatus({ studioBaseUrl, studioVoiceTtsConfig }: UseStudioStatusInput) {
  const discoverMutation = useDiscoverVoiceTts();
  const [discovery, setDiscovery] = useState<VoiceTtsDiscoveryResult | null>(null);
  const mountedRef = useRef(true);

  async function refreshStatus() {
    try {
      const res = await discoverMutation.mutateAsync({ voiceTts: studioVoiceTtsConfig });
      if (!mountedRef.current) return;
      setDiscovery(res);
    } catch {
      // Discovery error is rendered in the status area.
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    void refreshStatus();
    return () => {
      mountedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studioBaseUrl]);

  return {
    discovery,
    refreshStatus: () => void refreshStatus(),
    pending: discoverMutation.isPending,
    errorText: discoverMutation.isError ? errorMessage(discoverMutation.error) : null,
  };
}
