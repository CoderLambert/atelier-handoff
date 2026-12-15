/**
 * @file 管理语音播报（TTS）设置的表单草稿、校验、保存、试听、连接测试与音色目录发现状态。
 * @implementation 以 VoiceTtsDraft 为核心状态，结合服务端配置基线计算脏项与结果签名，并向视图返回分区数据与动作。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { type VoiceTtsConfig, type VoiceTtsEngine } from '@shared/types';
import type { VoiceTtsProviderEntry } from '@/api/types';
import { useUiLanguage, useUiTranslation } from '@/i18n';
import { voiceTtsPlayer } from '@features/voice-tts';
import { useTestVoiceTts } from '@/use-query/settings/use-test-voice-tts';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import {
  CUSTOM_TTS_PROVIDER_VALUE,
  isStaleVoiceTtsProvider,
} from '@features/inspector/settings/voice-tts-options';
import { playVoicePreview, stopVoicePreview, useVoicePreviewKey } from '../voice-preview';
import {
  buildVoiceTtsPayload,
  changeVoiceTtsEngine,
  countVoiceTtsDraftChanges,
  createVoiceTtsDraft,
  normalizeVoiceTtsConfig,
  voiceTtsConfigSignature,
  voiceTtsDraftSignature,
  type VoiceTtsDraft,
  type VoiceTtsDraftField,
  type VoiceTtsValidationIssue,
} from './tts-draft';
import {
  resolveTtsCatalogFeedback,
  resolveTtsFieldErrors,
  resolveTtsPreviewFeedback,
  resolveTtsSaveError,
  resolveTtsTestFeedback,
  type TestOutcome,
} from './tts-feedback';
import { ttsEngineLabelKey } from './tts-labels';
import { buildTtsPresetOptions, resolveTtsCredentialSummary } from './tts-selectors';
import { useVoiceTtsDiscovery } from './use-voice-tts-discovery';

export interface UseVoiceTtsSettingsInput {
  voiceTts?: VoiceTtsConfig;
  voiceTtsSecret?: boolean;
  ttsProviders: VoiceTtsProviderEntry[];
  onDirtyChange?: (dirty: boolean) => void;
}

export function useVoiceTtsSettings({
  voiceTts,
  voiceTtsSecret,
  ttsProviders,
  onDirtyChange,
}: UseVoiceTtsSettingsInput) {
  const { t } = useUiTranslation('inspector');
  const { locale } = useUiLanguage();
  const updateMutation = useUpdateAppConfig();
  const testMutation = useTestVoiceTts();
  const discoveryState = useVoiceTtsDiscovery(ttsProviders);
  const previewPlayingKey = useVoicePreviewKey();

  const serverConfig = useMemo(() => normalizeVoiceTtsConfig(voiceTts), [voiceTts]);
  const serverSignature = useMemo(() => voiceTtsConfigSignature(serverConfig), [serverConfig]);

  const [baseline, setBaseline] = useState<VoiceTtsConfig>(() => normalizeVoiceTtsConfig(voiceTts));
  const [draft, setDraft] = useState<VoiceTtsDraft>(() => createVoiceTtsDraft(voiceTts));
  const [validationError, setValidationError] = useState<VoiceTtsValidationIssue | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [externalNotice, setExternalNotice] = useState(false);
  const [testAction, setTestAction] = useState<'preview' | 'connect' | null>(null);
  const [previewOutcome, setPreviewOutcome] = useState<TestOutcome | null>(null);
  const [connectionOutcome, setConnectionOutcome] = useState<TestOutcome | null>(null);
  const [playbackError, setPlaybackError] = useState<{ signature: string; message: string } | null>(
    null,
  );

  const mountedRef = useRef(true);
  const initialDiscoveryRef = useRef(false);
  const serverSignatureRef = useRef(serverSignature);
  const ownSaveSignatureRef = useRef<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const fieldRefs = useRef<Partial<Record<VoiceTtsDraftField, HTMLElement | null>>>({});

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (serverSignatureRef.current === serverSignature) return;
    if (ownSaveSignatureRef.current === serverSignature) {
      ownSaveSignatureRef.current = null;
      serverSignatureRef.current = serverSignature;
      setBaseline(serverConfig);
      setExternalNotice(false);
      return;
    }
    serverSignatureRef.current = serverSignature;
    const currentDraft = draftRef.current;
    const currentBaseline = baselineRef.current;
    const wasClean = countVoiceTtsDraftChanges(currentDraft, currentBaseline) === 0;
    setBaseline(serverConfig);
    if (wasClean) {
      setDraft(createVoiceTtsDraft(serverConfig));
      setExternalNotice(false);
      setSavedNotice(false);
    } else {
      setExternalNotice(true);
    }
  }, [serverSignature, serverConfig]);

  const signature = voiceTtsDraftSignature(draft);
  const dirtyCount = countVoiceTtsDraftChanges(draft, baseline);
  const dirty = dirtyCount > 0 || draft.apiKey.trim() !== '' || draft.clearSecret;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  useEffect(() => {
    if (!validationError) return;
    const field = validationError.field;
    if (field === 'general') return;
    fieldRefs.current[field]?.focus();
  }, [validationError]);

  const registerField = useCallback(
    (field: VoiceTtsDraftField) => (element: HTMLElement | null) => {
      fieldRefs.current[field] = element;
    },
    [],
  );

  function failValidation(issue: VoiceTtsValidationIssue) {
    setValidationError(issue);
    setSavedNotice(false);
    updateMutation.reset();
  }

  function updateDraft(patch: Partial<VoiceTtsDraft>) {
    setDraft((prev) => ({ ...prev, ...patch }));
    setSavedNotice(false);
    setValidationError(null);
    updateMutation.reset();
  }

  async function runDiscover(draftSnapshot: VoiceTtsDraft, fromUser: boolean) {
    const outcome = await discoveryState.runDiscover(draftSnapshot);
    if (!mountedRef.current) return;
    if (outcome.invalid) {
      if (fromUser) failValidation(outcome.invalid);
      return;
    }
    if (
      outcome.result?.ok &&
      outcome.result.voices.some((item) => item.id === draftSnapshot.voice)
    ) {
      setDraft((prev) =>
        prev.voice === draftSnapshot.voice ? { ...prev, customVoiceMode: false } : prev,
      );
    }
  }

  useEffect(() => {
    if (initialDiscoveryRef.current) return;
    initialDiscoveryRef.current = true;
    if (draftRef.current.engine === 'openai-compatible') {
      void runDiscover(draftRef.current, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleEngineChange(nextEngine: VoiceTtsEngine) {
    const nextDraft = changeVoiceTtsEngine(draft, nextEngine, ttsProviders);
    setDraft(nextDraft);
    setSavedNotice(false);
    setValidationError(null);
    setExternalNotice(false);
    updateMutation.reset();
    testMutation.reset();
    setConnectionOutcome(null);
    setPreviewOutcome(null);
    setPlaybackError(null);
    discoveryState.reset();
    stopVoicePreview();
    if (nextEngine === 'openai-compatible') void runDiscover(nextDraft, false);
  }

  function handleRestore() {
    setDraft(createVoiceTtsDraft(baseline));
    setValidationError(null);
    setSavedNotice(false);
    setExternalNotice(false);
    updateMutation.reset();
    testMutation.reset();
    setConnectionOutcome(null);
    setPreviewOutcome(null);
    setPlaybackError(null);
    stopVoicePreview();
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    setValidationError(null);
    setSavedNotice(false);
    const payload = buildVoiceTtsPayload(draft, ttsProviders);
    if (!payload.ok) {
      failValidation(payload.error);
      return;
    }
    ownSaveSignatureRef.current = voiceTtsConfigSignature(payload.voiceTts);
    try {
      await updateMutation.mutateAsync({
        voiceTts: payload.voiceTts,
        ...(payload.voiceTtsSecret !== undefined ? { voiceTtsSecret: payload.voiceTtsSecret } : {}),
      });
      if (!mountedRef.current) return;
      voiceTtsPlayer.clearCache();
      const savedDraft = createVoiceTtsDraft(payload.voiceTts);
      setBaseline(payload.voiceTts);
      setDraft((prev) => ({
        ...savedDraft,
        apiKey: '',
        clearSecret: false,
        customVoiceMode:
          savedDraft.voice === prev.voice.trim()
            ? prev.customVoiceMode
            : savedDraft.customVoiceMode,
      }));
      setSavedNotice(true);
      setExternalNotice(false);
    } catch {
      ownSaveSignatureRef.current = null;
      // Mutation error is rendered in the save bar.
    }
  }

  async function handlePreview() {
    if (previewPlayingKey === 'tts-preview') {
      stopVoicePreview();
      return;
    }
    if (testAction !== null) return;
    const payload = buildVoiceTtsPayload(draft, ttsProviders);
    if (!payload.ok) {
      failValidation(payload.error);
      return;
    }
    const resultSignature = signature;
    setTestAction('preview');
    setPlaybackError(null);
    testMutation.reset();
    try {
      const result = await testMutation.mutateAsync({
        voiceTts: payload.voiceTts,
        ...(payload.voiceTtsSecret !== undefined ? { voiceTtsSecret: payload.voiceTtsSecret } : {}),
        locale,
      });
      if (!mountedRef.current) return;
      setPreviewOutcome({ signature: resultSignature, result });
      if (result.ok && result.audioBase64) {
        try {
          await playVoicePreview(
            'tts-preview',
            result.audioBase64,
            result.mimeType || 'audio/mpeg',
            {
              playbackRate:
                payload.voiceTts.engine === 'google-gemini' ? payload.voiceTts.speed : undefined,
            },
          );
        } catch (playError) {
          if (!mountedRef.current) return;
          const message = playError instanceof Error ? playError.message : String(playError);
          setPlaybackError({ signature: resultSignature, message });
        }
      }
    } catch (error) {
      if (!mountedRef.current) return;
      setPreviewOutcome({ signature: resultSignature, error });
    } finally {
      if (mountedRef.current) setTestAction(null);
    }
  }

  async function handleTestConnection() {
    if (testAction !== null) return;
    const payload = buildVoiceTtsPayload(draft, ttsProviders);
    if (!payload.ok) {
      failValidation(payload.error);
      return;
    }
    const resultSignature = signature;
    setTestAction('connect');
    testMutation.reset();
    try {
      const result = await testMutation.mutateAsync({ voiceTts: payload.voiceTts });
      if (!mountedRef.current) return;
      setConnectionOutcome({ signature: resultSignature, result });
    } catch (error) {
      if (!mountedRef.current) return;
      setConnectionOutcome({ signature: resultSignature, error });
    } finally {
      if (mountedRef.current) setTestAction(null);
    }
  }

  const staleLinkedProvider = isStaleVoiceTtsProvider(
    draft.providerId !== CUSTOM_TTS_PROVIDER_VALUE ? draft.providerId : undefined,
    ttsProviders,
    draft.engine,
  );
  const { modelPresets, voicePresets, currentVoiceLabel } = buildTtsPresetOptions(
    draft.engine,
    discoveryState.discoveredModels,
    discoveryState.discoveredVoices,
    draft.voice,
  );
  const linkedProvider = ttsProviders.find(
    (item) => item.engine === draft.engine && item.id === draft.providerId,
  );
  const credentialSummary = resolveTtsCredentialSummary({
    clearSecret: draft.clearSecret,
    apiKey: draft.apiKey,
    hasStoredSecret: Boolean(voiceTtsSecret),
    linkedProviderName: linkedProvider?.name,
  });

  const fieldErrors = resolveTtsFieldErrors(validationError);
  const saveErrorText = resolveTtsSaveError(
    validationError,
    updateMutation.error,
    updateMutation.isError,
  );

  return {
    draft,
    disabled: updateMutation.isPending,
    dirty,
    fieldErrors,
    registerField,
    updateDraft,
    handleEngineChange,
    handleRestore,
    onSubmit: (event: FormEvent) => void handleSave(event),
    onPreview: () => void handlePreview(),
    onTestConnection: () => void handleTestConnection(),
    onRefreshCatalog: () => void runDiscover(draft, true),
    engineLabel: t(ttsEngineLabelKey(draft.engine)),
    currentVoiceLabel,
    credentialSummary,
    voicePresets,
    modelPresets,
    staleLinkedProvider,
    discoveredCount: discoveryState.discoveredVoices.length,
    showCatalogAction: draft.engine === 'openai-compatible',
    previewPending: testAction === 'preview',
    connectionPending: testAction === 'connect',
    previewPlaying: previewPlayingKey === 'tts-preview',
    catalogPending: discoveryState.pending,
    previewFeedback: resolveTtsPreviewFeedback(
      previewOutcome,
      playbackError,
      signature,
      draft.engine,
    ),
    connectionFeedback: resolveTtsTestFeedback(
      connectionOutcome,
      signature,
      draft.engine,
      'connect',
    ),
    catalogFeedback: resolveTtsCatalogFeedback(discoveryState.discovery, signature),
    dirtyCount,
    saving: updateMutation.isPending,
    saveErrorText,
    savedNotice,
    externalNotice,
    hasStoredSecret: Boolean(voiceTtsSecret),
  };
}
