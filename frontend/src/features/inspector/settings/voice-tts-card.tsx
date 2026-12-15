/**
 * @file 提供设置页「语音」分区的语音播报（TTS）配置卡片（合成引擎与凭证、模型音色与风格、自动播报与朗读策略）。
 * @implementation 支持 Google Gemini、火山方舟 Agent Plan（Doubao Seed-TTS 2.0）与 OpenAI 兼容端点三引擎、兼容提供商密钥关联与独立 0600 密钥、动态音色发现、实时试听播放及长文本/Markdown 清洗策略保存。
 * @updated 2026-12-15T23:25:00+08:00
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, Check, Loader2, Play, RefreshCw, Square } from 'lucide-react';
import {
  defaultVoiceTtsConfig,
  VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS,
  VOICE_TTS_MAX_SPEED,
  VOICE_TTS_MIN_SPEED,
  voiceTtsConfigSchema,
  type VoiceTtsCodeBlockMode,
  type VoiceTtsConfig,
  type VoiceTtsDiscoveryModel,
  type VoiceTtsDiscoveryVoice,
  type VoiceTtsEngine,
  type VoiceTtsGatewayMode,
} from '@shared/types';
import type { VoiceTtsProviderEntry } from '@/api/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Switch } from '@components/ui/switch';
import { useUiLanguage, useUiTranslation } from '@/i18n';
import {
  createWebAudioElement,
  stopVoiceTtsPlayback,
  voiceTtsPlayer,
  type TtsAudioElementLike,
} from '@features/voice-tts';
import { useDiscoverVoiceTts } from '@/use-query/settings/use-discover-voice-tts';
import { useTestVoiceTts } from '@/use-query/settings/use-test-voice-tts';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import { errorMessage } from '../shared';
import {
  CUSTOM_TTS_PROVIDER_VALUE,
  CUSTOM_TTS_VOICE_VALUE,
  defaultModelForTtsEngine,
  defaultVoiceForTtsEngine,
  filterVoiceTtsProviders,
  isPresetVoice,
  isStaleVoiceTtsProvider,
  mergeDiscoveredVoicePresets,
  modelPresetsForTtsEngine,
} from './voice-tts-options';

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function VoiceTtsSettingsCard({
  voiceTts,
  voiceTtsSecret,
  ttsProviders,
}: {
  voiceTts?: VoiceTtsConfig;
  voiceTtsSecret?: boolean;
  ttsProviders: VoiceTtsProviderEntry[];
}) {
  const { t } = useUiTranslation('inspector');
  const { locale } = useUiLanguage();
  const id = useId();
  const mutation = useUpdateAppConfig();
  const testMutation = useTestVoiceTts();
  const discoverMutation = useDiscoverVoiceTts();
  const [discoveredModels, setDiscoveredModels] = useState<VoiceTtsDiscoveryModel[]>([]);
  const [discoveredVoices, setDiscoveredVoices] = useState<VoiceTtsDiscoveryVoice[]>([]);

  const initial: VoiceTtsConfig = { ...defaultVoiceTtsConfig(), ...(voiceTts ?? {}) };
  const [engine, setEngine] = useState<VoiceTtsEngine>(initial.engine);
  const [gatewayMode, setGatewayMode] = useState<VoiceTtsGatewayMode>(
    initial.gatewayMode ?? 'plan',
  );
  const [providerId, setProviderId] = useState(initial.providerId ?? CUSTOM_TTS_PROVIDER_VALUE);
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [clearSecret, setClearSecret] = useState(false);

  const [model, setModel] = useState(initial.model ?? defaultModelForTtsEngine(initial.engine));
  const [voice, setVoice] = useState(initial.voice ?? defaultVoiceForTtsEngine(initial.engine));
  const [customVoiceMode, setCustomVoiceMode] = useState(
    () => !isPresetVoice(initial.engine, initial.voice ?? defaultVoiceForTtsEngine(initial.engine)),
  );
  const [speed, setSpeed] = useState(initial.speed ?? 1.0);
  const [stylePrompt, setStylePrompt] = useState(initial.stylePrompt ?? '');
  const [language, setLanguage] = useState(initial.language ?? '');

  const [autoPlay, setAutoPlay] = useState(initial.autoPlay ?? false);
  const [autoPlayMaxChars, setAutoPlayMaxChars] = useState(
    String(initial.autoPlayMaxChars ?? VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS),
  );
  const [codeBlockMode, setCodeBlockMode] = useState<VoiceTtsCodeBlockMode>(
    initial.codeBlockMode ?? 'skip',
  );
  const [stripLinks, setStripLinks] = useState(initial.stripLinks !== false);

  const [validationError, setValidationError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | TtsAudioElementLike | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  const stopPreviewAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewPlaying(false);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopPreviewAudio();
    };
  }, []);

  useEffect(() => {
    if (!voiceTts) return;
    setEngine(voiceTts.engine);
    if (voiceTts.baseUrl !== undefined) setBaseUrl(voiceTts.baseUrl);
    if (voiceTts.model) setModel(voiceTts.model);
    if (voiceTts.voice) {
      setVoice(voiceTts.voice);
      if (voiceTts.engine === 'openai-compatible') {
        void runDiscover();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceTts?.engine, voiceTts?.model, voiceTts?.voice, voiceTts?.baseUrl]);

  const visibleProviders = filterVoiceTtsProviders(ttsProviders, engine);
  const staleLinkedProvider = isStaleVoiceTtsProvider(
    providerId !== CUSTOM_TTS_PROVIDER_VALUE ? providerId : undefined,
    ttsProviders,
    engine,
  );
  const staticModelPresets = modelPresetsForTtsEngine(engine);
  const modelPresets =
    engine === 'openai-compatible' && discoveredModels.length > 0
      ? Array.from(new Set([...discoveredModels.map((m) => m.id), ...staticModelPresets]))
      : staticModelPresets;
  const voicePresets = mergeDiscoveredVoicePresets(
    engine,
    engine === 'openai-compatible' ? discoveredVoices : [],
  );

  async function runDiscover() {
    if (engine !== 'openai-compatible') return;
    const draft = buildValidatedDraft();
    if (!draft) return;
    try {
      const res = await discoverMutation.mutateAsync({
        voiceTts: draft.voiceTts,
        voiceTtsSecret: draft.voiceTtsSecret,
      });
      if (!mountedRef.current) return;
      if (res.ok) {
        setDiscoveredModels(res.models);
        setDiscoveredVoices(res.voices);
        if (res.voices.some((item) => item.id === voice)) {
          setCustomVoiceMode(false);
        }
      }
    } catch {
      // Discovery error is rendered below.
    }
  }

  useEffect(() => {
    if (engine === 'openai-compatible') {
      void runDiscover();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  function handleEngineChange(next: VoiceTtsEngine) {
    stopPreviewAudio();
    setEngine(next);
    setModel(defaultModelForTtsEngine(next));
    const nextVoice = defaultVoiceForTtsEngine(next);
    setVoice(nextVoice);
    setCustomVoiceMode(false);
    setDiscoveredModels([]);
    setDiscoveredVoices([]);
    if (next === 'openai-compatible') {
      setProviderId(CUSTOM_TTS_PROVIDER_VALUE);
    } else {
      const matchingProviders = filterVoiceTtsProviders(ttsProviders, next);
      if (
        providerId !== CUSTOM_TTS_PROVIDER_VALUE &&
        !matchingProviders.some((p) => p.id === providerId)
      ) {
        setProviderId(matchingProviders[0]?.id ?? CUSTOM_TTS_PROVIDER_VALUE);
      }
    }
    setSavedNotice(false);
    setValidationError('');
    testMutation.reset();
    discoverMutation.reset();
  }

  function buildValidatedDraft(): {
    voiceTts: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
  } | null {
    const trimmedMaxChars = autoPlayMaxChars.trim();
    const parsedMaxChars =
      trimmedMaxChars === ''
        ? VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS
        : /^\d+$/.test(trimmedMaxChars)
          ? Number.parseInt(trimmedMaxChars, 10)
          : Number.NaN;
    const linked =
      providerId !== CUSTOM_TTS_PROVIDER_VALUE &&
      visibleProviders.some((item) => item.id === providerId)
        ? providerId
        : undefined;
    const candidate = {
      engine,
      gatewayMode,
      ...(linked ? { providerId: linked } : {}),
      ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
      ...(model.trim() ? { model: model.trim() } : {}),
      ...(voice.trim() ? { voice: voice.trim() } : {}),
      speed,
      ...(stylePrompt.trim() ? { stylePrompt: stylePrompt.trim() } : {}),
      ...(language.trim() ? { language: language.trim() } : {}),
      autoPlay,
      autoPlayMaxChars: parsedMaxChars,
      codeBlockMode,
      stripLinks,
    };

    const parsed = voiceTtsConfigSchema.safeParse(candidate);
    if (!parsed.success) {
      setValidationError(t('settings.voiceTtsInvalidConfig'));
      return null;
    }

    let secretUpdate: string | null | undefined;
    if (clearSecret) secretUpdate = null;
    else if (apiKey.trim()) secretUpdate = apiKey.trim();

    return {
      voiceTts: parsed.data,
      ...(secretUpdate !== undefined ? { voiceTtsSecret: secretUpdate } : {}),
    };
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setValidationError('');
    setSavedNotice(false);
    const draft = buildValidatedDraft();
    if (!draft) return;

    try {
      await mutation.mutateAsync({
        voiceTts: draft.voiceTts,
        ...(draft.voiceTtsSecret !== undefined ? { voiceTtsSecret: draft.voiceTtsSecret } : {}),
      });
      voiceTtsPlayer.clearCache();
      setApiKey('');
      setClearSecret(false);
      setSavedNotice(true);
    } catch {
      // Mutation error is rendered below.
    }
  }

  async function runPreviewTest() {
    if (previewPlaying) {
      stopPreviewAudio();
      return;
    }
    setValidationError('');
    const draft = buildValidatedDraft();
    if (!draft) return;
    stopVoiceTtsPlayback();
    try {
      const result = await testMutation.mutateAsync({ ...draft, locale });
      if (!mountedRef.current) return;
      if (result.ok && result.audioBase64) {
        stopPreviewAudio();
        const blob = base64ToBlob(result.audioBase64, result.mimeType || 'audio/mpeg');
        const url = URL.createObjectURL(blob);
        previewUrlRef.current = url;
        const audio = new Audio(url);
        if (draft.voiceTts.engine === 'google-gemini') {
          audio.playbackRate = draft.voiceTts.speed;
        }
        audio.onended = () => stopPreviewAudio();
        audioRef.current = audio;
        setPreviewPlaying(true);
        try {
          await audio.play();
        } catch (playErr) {
          try {
            const webAudio = await createWebAudioElement(blob);
            if (!mountedRef.current) return;
            if (draft.voiceTts.engine === 'google-gemini') {
              webAudio.playbackRate = draft.voiceTts.speed;
            }
            webAudio.onended = () => stopPreviewAudio();
            audioRef.current = webAudio;
            await webAudio.play();
          } catch {
            stopPreviewAudio();
            const msg = playErr instanceof Error ? playErr.message : String(playErr);
            setValidationError(`试听播放失败（${result.mimeType || 'unknown'}）：${msg}`);
          }
        }
      }
    } catch {
      // Mutation error is rendered below.
    }
  }

  const testResult = testMutation.data;
  const testTargetLabel = testResult?.engine
    ? [testResult.engine, testResult.voice].filter(Boolean).join(' / ')
    : engine;

  return (
    <form className="settings-form" onSubmit={(e) => void save(e)} noValidate>
      {/* 1. 合成引擎与凭证 */}
      <fieldset className="settings-form-section" disabled={mutation.isPending}>
        <legend>{t('settings.voiceTtsEngineCardTitle')}</legend>
        <p className="settings-section-description m-0">{t('settings.voiceTtsEngineCardHint')}</p>

        <div className="mt-3 flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="min-w-[240px] flex-1">
              <Select value={engine} onValueChange={(v) => handleEngineChange(v as VoiceTtsEngine)}>
                <SelectTrigger
                  id={`${id}-engine`}
                  aria-label={t('settings.voiceTtsEngineLabel')}
                  className="w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    <SelectItem value="google-gemini">
                      {t('settings.voiceTtsEngineGemini')}
                    </SelectItem>
                    <SelectItem value="volcengine-agent-plan">
                      {t('settings.voiceTtsEngineVolcengine')}
                    </SelectItem>
                    <SelectItem value="openai-compatible">
                      {t('settings.voiceTtsEngineOpenAi')}
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void runPreviewTest()}
              disabled={testMutation.isPending || mutation.isPending}
            >
              {testMutation.isPending ? (
                <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
              ) : previewPlaying ? (
                <Square data-icon="inline-start" aria-hidden="true" />
              ) : (
                <Play data-icon="inline-start" aria-hidden="true" />
              )}
              {testMutation.isPending
                ? t('settings.voiceTtsTesting')
                : previewPlaying
                  ? t('settings.voiceTtsTestStop')
                  : t('settings.voiceTtsTest')}
            </Button>

            {engine === 'openai-compatible' ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void runDiscover()}
                disabled={discoverMutation.isPending || mutation.isPending}
              >
                {discoverMutation.isPending ? (
                  <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <RefreshCw data-icon="inline-start" aria-hidden="true" />
                )}
                {discoverMutation.isPending
                  ? t('settings.voiceTtsRefreshingCatalog')
                  : t('settings.voiceTtsRefreshCatalog')}
              </Button>
            ) : null}
          </div>

          {engine === 'openai-compatible' && discoverMutation.data ? (
            <div
              className={
                discoverMutation.data.ok
                  ? 'flex items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs text-muted-foreground'
                  : 'flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive'
              }
              role={discoverMutation.data.ok ? 'status' : 'alert'}
              aria-live="polite"
            >
              {discoverMutation.data.ok ? (
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {discoverMutation.data.ok
                  ? t('settings.voiceTtsDiscoverOk', {
                      voices: discoverMutation.data.voices.length,
                      models: discoverMutation.data.models.length,
                    })
                  : t('settings.voiceTtsDiscoverFailed', {
                      message:
                        discoverMutation.data.message || t('settings.voiceSttTestUnknownError'),
                    })}
              </span>
            </div>
          ) : null}

          {testResult ? (
            <div
              className={
                testResult.ok
                  ? 'flex items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs text-foreground'
                  : 'flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive'
              }
              role={testResult.ok ? 'status' : 'alert'}
              aria-live="polite"
            >
              {testResult.ok ? (
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {testResult.ok
                  ? t('settings.voiceTtsTestOk', {
                      target: testTargetLabel,
                      ms: testResult.latencyMs,
                    })
                  : t('settings.voiceTtsTestFailed', {
                      target: testTargetLabel,
                      message: testResult.message || t('settings.voiceSttTestUnknownError'),
                    })}
              </span>
            </div>
          ) : testMutation.isError ? (
            <p className="settings-error m-0" role="alert">
              {errorMessage(testMutation.error)}
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-provider`} className="text-xs font-medium text-foreground">
                {t('settings.voiceTtsLinkedProvider')}
              </label>
              <Select
                value={providerId}
                onValueChange={(value) => {
                  setProviderId(value);
                  setSavedNotice(false);
                }}
              >
                <SelectTrigger
                  id={`${id}-provider`}
                  aria-label={t('settings.voiceTtsLinkedProvider')}
                  className="w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    <SelectItem value={CUSTOM_TTS_PROVIDER_VALUE}>
                      {t('settings.voiceTtsLinkedProviderNone')}
                    </SelectItem>
                    {visibleProviders.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name} ({item.id})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <span className="text-xs text-muted-foreground">
                {t('settings.voiceTtsLinkedProviderHint')}
              </span>
              {staleLinkedProvider ? (
                <span className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {t('settings.voiceTtsLinkedProviderStale', { provider: providerId })}
                </span>
              ) : null}
            </div>

            {engine === 'volcengine-agent-plan' ? (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${id}-gateway-mode`}
                  className="text-xs font-medium text-foreground"
                >
                  {t('settings.voiceTtsGatewayModeLabel')}
                </label>
                <Select
                  value={gatewayMode}
                  onValueChange={(value) => {
                    setGatewayMode(value as VoiceTtsGatewayMode);
                    setSavedNotice(false);
                  }}
                >
                  <SelectTrigger
                    id={`${id}-gateway-mode`}
                    aria-label={t('settings.voiceTtsGatewayModeLabel')}
                    className="w-full min-w-0"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectGroup>
                      <SelectItem value="plan">{t('settings.voiceTtsGatewayModePlan')}</SelectItem>
                      <SelectItem value="standard">
                        {t('settings.voiceTtsGatewayModeStandard')}
                      </SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-language`} className="text-xs font-medium text-foreground">
                  {t('settings.voiceTtsLanguageLabel')}
                </label>
                <Input
                  id={`${id}-language`}
                  className="field settings-input"
                  value={language}
                  onChange={(e) => {
                    setLanguage(e.target.value);
                    setSavedNotice(false);
                  }}
                  placeholder={t('settings.voiceTtsLanguagePlaceholder')}
                />
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`${id}-key`} className="text-xs font-medium text-foreground">
                  {t('settings.voiceTtsApiKey')}
                </label>
                {voiceTtsSecret && !clearSecret ? (
                  <Badge variant="secondary">{t('settings.voiceSttSecretStored')}</Badge>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  id={`${id}-key`}
                  className="field settings-input flex-1"
                  type="password"
                  autoComplete="new-password"
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    if (e.target.value) setClearSecret(false);
                    setSavedNotice(false);
                  }}
                  placeholder={t('settings.voiceTtsApiKeyPlaceholder')}
                />
                {voiceTtsSecret ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setClearSecret((prev) => !prev);
                      setApiKey('');
                      setSavedNotice(false);
                    }}
                  >
                    {clearSecret
                      ? t('settings.voiceSttSecretKeep')
                      : t('settings.voiceSttSecretClear')}
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-url`} className="text-xs font-medium text-foreground">
                {t('settings.voiceTtsBaseUrl')}
              </label>
              <Input
                id={`${id}-url`}
                className="field settings-input"
                value={baseUrl}
                onChange={(e) => {
                  setBaseUrl(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={
                  engine === 'volcengine-agent-plan'
                    ? t('settings.voiceTtsBaseUrlPlaceholderVolcengine')
                    : engine === 'openai-compatible'
                      ? t('settings.voiceTtsBaseUrlPlaceholderOpenAi')
                      : t('settings.voiceTtsBaseUrlPlaceholderGemini')
                }
              />
              <span className="text-xs text-muted-foreground">
                {t('settings.voiceTtsBaseUrlHint')}
              </span>
            </div>
          </div>
        </div>
      </fieldset>

      {/* 2. 模型、音色与风格 */}
      <fieldset className="settings-form-section" disabled={mutation.isPending}>
        <legend>{t('settings.voiceTtsVoiceCardTitle')}</legend>
        <p className="settings-section-description m-0">{t('settings.voiceTtsVoiceCardHint')}</p>

        <div className="mt-3 flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-model`} className="text-xs font-medium text-foreground">
                {t('settings.voiceTtsModelLabel')}
              </label>
              <Input
                id={`${id}-model`}
                list={`${id}-model-presets`}
                className="field settings-input"
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={t('settings.voiceTtsModelCustomPlaceholder')}
              />
              <datalist id={`${id}-model-presets`}>
                {modelPresets.map((preset) => (
                  <option key={preset} value={preset} />
                ))}
              </datalist>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-voice-preset`} className="text-xs font-medium text-foreground">
                {t('settings.voiceTtsVoiceLabel')}
              </label>
              <Select
                value={customVoiceMode ? CUSTOM_TTS_VOICE_VALUE : voice}
                onValueChange={(value) => {
                  if (value === CUSTOM_TTS_VOICE_VALUE) {
                    setCustomVoiceMode(true);
                  } else {
                    setCustomVoiceMode(false);
                    setVoice(value);
                  }
                  setSavedNotice(false);
                }}
              >
                <SelectTrigger
                  id={`${id}-voice-preset`}
                  aria-label={t('settings.voiceTtsVoiceLabel')}
                  className="w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    {voicePresets.map((preset) => (
                      <SelectItem key={preset.id} value={preset.id}>
                        {preset.label}
                      </SelectItem>
                    ))}
                    <SelectItem value={CUSTOM_TTS_VOICE_VALUE}>
                      {t('settings.voiceTtsVoicePresetCustom')}
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          {customVoiceMode ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-voice-custom`} className="text-xs font-medium text-foreground">
                {t('settings.voiceTtsVoiceCustomLabel')}
              </label>
              <Input
                id={`${id}-voice-custom`}
                className="field settings-input"
                value={voice}
                onChange={(e) => {
                  setVoice(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={t('settings.voiceTtsVoiceCustomPlaceholder')}
              />
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-speed`} className="text-xs font-medium text-foreground">
                {t('settings.voiceTtsSpeedLabel', { speed: speed.toFixed(2).replace(/\.00$/, '') })}
              </label>
              <input
                id={`${id}-speed`}
                type="range"
                min={VOICE_TTS_MIN_SPEED}
                max={VOICE_TTS_MAX_SPEED}
                step={0.05}
                value={speed}
                onChange={(e) => {
                  setSpeed(Number(e.target.value));
                  setSavedNotice(false);
                }}
                className="h-9 w-full accent-primary"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-style`} className="text-xs font-medium text-foreground">
                {t('settings.voiceTtsStylePromptLabel')}
              </label>
              <Input
                id={`${id}-style`}
                className="field settings-input"
                value={stylePrompt}
                onChange={(e) => {
                  setStylePrompt(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={t('settings.voiceTtsStylePromptPlaceholder')}
              />
            </div>
          </div>
        </div>
      </fieldset>

      {/* 3. 自动播报与朗读策略 */}
      <fieldset className="settings-form-section" disabled={mutation.isPending}>
        <legend>{t('settings.voiceTtsPolicyCardTitle')}</legend>
        <p className="settings-section-description m-0">{t('settings.voiceTtsPolicyCardHint')}</p>

        <div className="mt-3 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <label htmlFor={`${id}-autoplay`} className="text-sm font-medium text-foreground">
                {t('settings.voiceTtsAutoPlayLabel')}
              </label>
              <span className="text-xs text-muted-foreground">
                {t('settings.voiceTtsAutoPlayDescription')}
              </span>
            </div>
            <Switch
              id={`${id}-autoplay`}
              checked={autoPlay}
              onCheckedChange={(checked) => {
                setAutoPlay(checked);
                setSavedNotice(false);
              }}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-max-chars`} className="text-xs font-medium text-foreground">
                {t('settings.voiceTtsAutoPlayMaxCharsLabel')}
              </label>
              <Input
                id={`${id}-max-chars`}
                type="number"
                min={100}
                max={20000}
                step={100}
                className="field settings-input"
                value={autoPlayMaxChars}
                onChange={(e) => {
                  setAutoPlayMaxChars(e.target.value);
                  setSavedNotice(false);
                }}
              />
              <span className="text-xs text-muted-foreground">
                {t('settings.voiceTtsAutoPlayMaxCharsHint')}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-code-mode`} className="text-xs font-medium text-foreground">
                {t('settings.voiceTtsCodeBlockModeLabel')}
              </label>
              <Select
                value={codeBlockMode}
                onValueChange={(value) => {
                  setCodeBlockMode(value as VoiceTtsCodeBlockMode);
                  setSavedNotice(false);
                }}
              >
                <SelectTrigger
                  id={`${id}-code-mode`}
                  aria-label={t('settings.voiceTtsCodeBlockModeLabel')}
                  className="w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    <SelectItem value="skip">{t('settings.voiceTtsCodeBlockSkip')}</SelectItem>
                    <SelectItem value="announce">
                      {t('settings.voiceTtsCodeBlockAnnounce')}
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <label htmlFor={`${id}-strip-links`} className="text-sm font-medium text-foreground">
                {t('settings.voiceTtsStripLinksLabel')}
              </label>
              <span className="text-xs text-muted-foreground">
                {t('settings.voiceTtsStripLinksDescription')}
              </span>
            </div>
            <Switch
              id={`${id}-strip-links`}
              checked={stripLinks}
              onCheckedChange={(checked) => {
                setStripLinks(checked);
                setSavedNotice(false);
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
            <div className="min-w-0 flex-1 text-xs" aria-live="polite">
              {validationError ? (
                <span className="settings-error" role="alert">
                  {validationError}
                </span>
              ) : mutation.isError ? (
                <span className="settings-error" role="alert">
                  {errorMessage(mutation.error)}
                </span>
              ) : savedNotice ? (
                <span className="inline-flex items-center gap-1.5 text-foreground" role="status">
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {t('settings.voiceTtsSaved')}
                </span>
              ) : null}
            </div>
            <Button type="submit" size="sm" disabled={mutation.isPending}>
              {mutation.isPending ? (
                <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
              ) : null}
              {t('settings.voiceTtsSave')}
            </Button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
