/**
 * @file 提供语音识别（STT）设置面板。
 * @implementation 采用显式保存与恢复草稿语义，支持自动、Google Gemini 与 OpenAI 兼容 Whisper 协议，详情默认折叠并展示带签名的连接测试结果。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, ChevronRight, Loader2, RotateCcw, Wifi } from 'lucide-react';
import type { VoiceSttConfig, VoiceSttProtocol, VoiceSttTestResult } from '@shared/types';
import type { VoiceSttProviderEntry } from '@/api/types';
import { Button } from '@components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';
import { errorMessage } from '@features/inspector/shared';
import { isStaleVoiceSttProvider } from '@features/inspector/voice-stt-options';
import { useTestVoiceStt } from '@/use-query/settings/use-test-voice-stt';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import { FeedbackBanner } from '../voice-feedback';
import type { InlineFeedback } from '../types';
import {
  buildVoiceSttPayload,
  countVoiceSttDraftChanges,
  createVoiceSttDraft,
  normalizeVoiceSttConfig,
  voiceSttConfigSignature,
  voiceSttDraftSignature,
  type VoiceSttDraft,
} from './stt-draft';
import { SttDetailsFields } from './stt-details-fields';

interface SttTestOutcome {
  signature: string;
  result?: VoiceSttTestResult;
  error?: unknown;
}

export interface VoiceSttSettingsProps {
  voiceStt?: VoiceSttConfig;
  voiceSttSecret?: boolean;
  sttProviders: VoiceSttProviderEntry[];
}

export function VoiceSttSettings({
  voiceStt,
  voiceSttSecret,
  sttProviders,
}: VoiceSttSettingsProps) {
  const { t } = useUiTranslation('inspector');
  const id = useId();
  const mutation = useUpdateAppConfig();
  const testMutation = useTestVoiceStt();

  const serverConfig = useMemo(() => normalizeVoiceSttConfig(voiceStt), [voiceStt]);
  const serverSignature = useMemo(() => voiceSttConfigSignature(serverConfig), [serverConfig]);

  const [baseline, setBaseline] = useState<VoiceSttConfig>(() => normalizeVoiceSttConfig(voiceStt));
  const [draft, setDraft] = useState<VoiceSttDraft>(() => createVoiceSttDraft(voiceStt));
  const [expanded, setExpanded] = useState(
    () =>
      (voiceStt?.protocol ?? 'auto') !== 'auto' ||
      Boolean(voiceStt?.model || voiceStt?.baseUrl || voiceStt?.providerId),
  );
  const [validationError, setValidationError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [externalNotice, setExternalNotice] = useState(false);
  const [testOutcome, setTestOutcome] = useState<SttTestOutcome | null>(null);

  const mountedRef = useRef(true);
  const serverSignatureRef = useRef(serverSignature);
  const ownSaveSignatureRef = useRef<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;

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
    const wasClean =
      countVoiceSttDraftChanges(draftRef.current, baselineRef.current) === 0 &&
      draftRef.current.apiKey.trim() === '' &&
      !draftRef.current.clearSecret;
    setBaseline(serverConfig);
    if (wasClean) {
      setDraft(createVoiceSttDraft(serverConfig));
      setExternalNotice(false);
      setSavedNotice(false);
    } else {
      setExternalNotice(true);
    }
  }, [serverSignature, serverConfig]);

  const signature = voiceSttDraftSignature(draft);
  const dirtyCount = countVoiceSttDraftChanges(draft, baseline);
  const staleLinkedProvider = isStaleVoiceSttProvider(voiceStt?.providerId, sttProviders);
  const showDetails = expanded || draft.protocol !== 'auto';

  function updateDraft(patch: Partial<VoiceSttDraft>) {
    setDraft((prev) => ({ ...prev, ...patch }));
    setValidationError('');
    setSavedNotice(false);
    mutation.reset();
  }

  async function handleSave(event?: FormEvent) {
    event?.preventDefault();
    setValidationError('');
    setSavedNotice(false);
    const payload = buildVoiceSttPayload(draft);
    if (!payload.ok) {
      setValidationError(t('settings.voiceSttInvalidConfig'));
      return;
    }
    ownSaveSignatureRef.current = voiceSttConfigSignature(payload.voiceStt);
    try {
      await mutation.mutateAsync({
        voiceStt: payload.voiceStt,
        ...(payload.voiceSttSecret !== undefined ? { voiceSttSecret: payload.voiceSttSecret } : {}),
      });
      if (!mountedRef.current) return;
      setBaseline(payload.voiceStt);
      setDraft({ ...createVoiceSttDraft(payload.voiceStt), apiKey: '', clearSecret: false });
      setSavedNotice(true);
      setExternalNotice(false);
    } catch {
      ownSaveSignatureRef.current = null;
      // Mutation error is rendered in the footer.
    }
  }

  function handleRestore() {
    setDraft(createVoiceSttDraft(baseline));
    setValidationError('');
    setSavedNotice(false);
    setExternalNotice(false);
    mutation.reset();
    testMutation.reset();
    setTestOutcome(null);
  }

  async function runConnectivityTest() {
    setValidationError('');
    const payload = buildVoiceSttPayload(draft);
    if (!payload.ok) {
      setValidationError(t('settings.voiceSttInvalidConfig'));
      return;
    }
    const resultSignature = signature;
    testMutation.reset();
    try {
      const result = await testMutation.mutateAsync(payload);
      if (!mountedRef.current) return;
      setTestOutcome({ signature: resultSignature, result });
    } catch (error) {
      if (!mountedRef.current) return;
      setTestOutcome({ signature: resultSignature, error });
    }
  }

  let testFeedback: InlineFeedback | null = null;
  if (testOutcome) {
    if (testOutcome.signature !== signature) {
      testFeedback = { tone: 'warning', stale: true, text: '' };
    } else if (testOutcome.result) {
      const result = testOutcome.result;
      const target = result.protocol
        ? result.model
          ? `${result.protocol} (${result.model})`
          : result.protocol
        : draft.protocol;
      testFeedback = result.ok
        ? {
            tone: 'success',
            stale: false,
            text: t('settings.voiceSttTestOk', { backend: target, ms: result.latencyMs }),
          }
        : {
            tone: 'error',
            stale: false,
            text: t('settings.voiceSttTestFailed', {
              backend: target,
              message: result.message || t('settings.voiceSttTestUnknownError'),
            }),
          };
    } else {
      testFeedback = { tone: 'error', stale: false, text: errorMessage(testOutcome.error) };
    }
  }

  const footerError = validationError
    ? validationError
    : mutation.isError
      ? errorMessage(mutation.error)
      : null;

  return (
    <fieldset className="settings-form-section" disabled={mutation.isPending}>
      <legend>{t('settings.voiceSttTitle')}</legend>
      <p className="settings-section-description m-0">{t('settings.voiceSttHint')}</p>

      {externalNotice ? (
        <FeedbackBanner tone="warning">{t('settings.voiceSttExternalUpdate')}</FeedbackBanner>
      ) : null}

      <form className="flex flex-col gap-4" onSubmit={(event) => void handleSave(event)} noValidate>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="min-w-[240px] flex-1">
            <Select
              value={draft.protocol}
              onValueChange={(value) => {
                const next = value as VoiceSttProtocol;
                updateDraft({ protocol: next });
                testMutation.reset();
                if (next !== 'auto') setExpanded(true);
              }}
            >
              <SelectTrigger
                id={`${id}-protocol`}
                aria-label={t('settings.voiceSttProtocolLabel')}
                className="w-full min-w-0"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  <SelectItem value="auto">{t('settings.voiceSttProtocolAuto')}</SelectItem>
                  <SelectItem value="google-gemini">
                    {t('settings.voiceSttProtocolGemini')}
                  </SelectItem>
                  <SelectItem value="openai-whisper">
                    {t('settings.voiceSttProtocolOpenAi')}
                  </SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void runConnectivityTest()}
            disabled={testMutation.isPending || mutation.isPending}
          >
            {testMutation.isPending ? (
              <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Wifi data-icon="inline-start" aria-hidden="true" />
            )}
            {testMutation.isPending ? t('settings.voiceSttTesting') : t('settings.voiceSttTest')}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={showDetails}
            aria-controls={`${id}-details`}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {showDetails ? (
              <ChevronDown data-icon="inline-start" aria-hidden="true" />
            ) : (
              <ChevronRight data-icon="inline-start" aria-hidden="true" />
            )}
            {showDetails ? t('settings.voiceSttHideDetails') : t('settings.voiceSttShowDetails')}
          </Button>
        </div>

        {testFeedback ? (
          <FeedbackBanner tone={testFeedback.stale ? 'warning' : testFeedback.tone}>
            {testFeedback.stale ? t('settings.voiceResultStale') : testFeedback.text}
          </FeedbackBanner>
        ) : null}

        {showDetails ? (
          <SttDetailsFields
            idPrefix={id}
            detailsId={`${id}-details`}
            draft={draft}
            providers={sttProviders}
            staleProviderId={staleLinkedProvider ? (voiceStt?.providerId ?? '') : undefined}
            secretStored={Boolean(voiceSttSecret)}
            onUpdate={updateDraft}
          />
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
          <div className="min-w-0 flex-1 text-xs" aria-live="polite">
            {footerError ? (
              <span className="settings-error" role="alert">
                {footerError}
              </span>
            ) : savedNotice ? (
              <span className="inline-flex items-center gap-1.5 text-foreground" role="status">
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {t('settings.voiceSttSaved')}
              </span>
            ) : dirtyCount > 0 ? (
              <span className="text-muted-foreground" role="status">
                {t('settings.voiceUnsavedCount', { count: dirtyCount })}
              </span>
            ) : null}
          </div>
          <div className="voice-summary-actions">
            {dirtyCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRestore}
                disabled={mutation.isPending}
              >
                <RotateCcw data-icon="inline-start" aria-hidden="true" />
                {t('settings.voiceTtsDiscardChanges')}
              </Button>
            ) : null}
            <Button type="submit" size="sm" disabled={mutation.isPending || dirtyCount === 0}>
              {mutation.isPending ? (
                <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
              ) : null}
              {t('settings.voiceSttSave')}
            </Button>
          </div>
        </div>
      </form>
    </fieldset>
  );
}
