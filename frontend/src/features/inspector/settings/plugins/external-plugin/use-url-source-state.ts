/**
 * @file 外部插件安装弹窗的 GitHub URL 来源隔离状态与预览请求 Hook。
 * @implementation 维护 URL 输入、预览结果、受信二次确认及 AbortController 竞态取消逻辑。
 * @updated 2026-12-26T06:33:00-08:00
 */
import { useRef, useState } from 'react';
import type { ExternalPluginPreviewResponse } from '@shared/plugins';
import { usePreviewExternalPlugin } from '@/use-query/plugins/use-preview-external-plugin';
import { isAbortError } from '../local-plugin-batch';
import { formatExternalPluginError } from './catalog';

export function useUrlSourceState(
  initialSource: string,
  initialPreview: ExternalPluginPreviewResponse | undefined,
  fallbackError: string,
) {
  const [urlSource, setUrlSource] = useState(initialSource);
  const [urlPreview, setUrlPreview] = useState<ExternalPluginPreviewResponse | undefined>(
    initialPreview,
  );
  const [urlPreviewing, setUrlPreviewing] = useState(false);
  const [urlErrorText, setUrlErrorText] = useState<string>();
  const [urlTrustedConfirmed, setUrlTrustedConfirmed] = useState(false);
  const [urlInstalling, setUrlInstalling] = useState(false);

  const urlPreviewMutation = usePreviewExternalPlugin();
  const urlAbortRef = useRef<AbortController | null>(null);
  const urlSeqRef = useRef(0);
  const urlPreviewMutateRef = useRef(urlPreviewMutation.mutateAsync);
  urlPreviewMutateRef.current = urlPreviewMutation.mutateAsync;
  const fallbackErrorRef = useRef(fallbackError);
  fallbackErrorRef.current = fallbackError;

  function cancelUrlRequests() {
    urlSeqRef.current += 1;
    urlAbortRef.current?.abort();
    urlAbortRef.current = null;
    setUrlPreviewing(false);
  }

  function resetUrlState(source: string, preview?: ExternalPluginPreviewResponse) {
    setUrlSource(source);
    setUrlPreview(preview);
    setUrlErrorText(undefined);
    setUrlTrustedConfirmed(false);
    setUrlInstalling(false);
  }

  async function inspectUrlSource(targetSource: string) {
    const trimmed = targetSource.trim();
    if (!trimmed) return;
    cancelUrlRequests();
    const seq = ++urlSeqRef.current;
    const controller = new AbortController();
    urlAbortRef.current = controller;
    setUrlPreviewing(true);
    setUrlErrorText(undefined);
    setUrlTrustedConfirmed(false);
    try {
      const result = await urlPreviewMutateRef.current({
        source: trimmed,
        signal: controller.signal,
      });
      if (controller.signal.aborted || urlSeqRef.current !== seq) return;
      setUrlPreview(result);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error) || urlSeqRef.current !== seq) return;
      setUrlPreview(undefined);
      setUrlErrorText(formatExternalPluginError(error, fallbackErrorRef.current));
    } finally {
      if (urlAbortRef.current === controller) urlAbortRef.current = null;
      if (urlSeqRef.current === seq) setUrlPreviewing(false);
    }
  }

  function handleUrlSourceChange(value: string) {
    cancelUrlRequests();
    setUrlSource(value);
    setUrlPreview(undefined);
    setUrlTrustedConfirmed(false);
    setUrlErrorText(undefined);
  }

  return {
    urlSource,
    urlPreview,
    urlPreviewing,
    urlErrorText,
    setUrlErrorText,
    urlTrustedConfirmed,
    setUrlTrustedConfirmed,
    urlInstalling,
    setUrlInstalling,
    cancelUrlRequests,
    resetUrlState,
    inspectUrlSource,
    handleUrlSourceChange,
  };
}
