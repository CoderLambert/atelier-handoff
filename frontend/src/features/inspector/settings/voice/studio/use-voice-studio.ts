/**
 * @file 管理角色音色工作台的音色生成、试听播放、预设保存/启用/删除与状态发现逻辑。
 * @implementation 组合状态发现、预设试听与工作台 API hooks，处理与播报草稿的切换确认，并向视图暴露分区状态与动作。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import {
  defaultVoiceTtsConfig,
  OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL,
  type VoiceTtsConfig,
  type VoiceTtsDiscoveryVoice,
} from '@shared/types';
import { useUiTranslation } from '@/i18n';
import { voiceTtsPlayer } from '@features/voice-tts';
import { useDeleteVoiceTtsPreset } from '@/use-query/settings/use-delete-voice-tts-preset';
import { useDesignVoiceTts } from '@/use-query/settings/use-design-voice-tts';
import { useSaveVoiceTtsPreset } from '@/use-query/settings/use-save-voice-tts-preset';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import { errorMessage } from '@features/inspector/shared';
import { base64ToBlob, playVoicePreview, stopVoicePreview } from '../voice-preview';
import type { VoiceFeedback } from '../types';
import { DEFAULT_STUDIO_TEMPLATE, STUDIO_TEMPLATES, type StudioLanguage } from './studio-templates';
import { useStudioPresetAudio } from './use-studio-preset-audio';
import { useStudioStatus } from './use-studio-status';

type PendingActivation = { kind: 'preset'; name: string } | { kind: 'saveAndUse' };

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface UseVoiceStudioInput {
  voiceTts?: VoiceTtsConfig;
  ttsHasUnsavedDraft?: boolean;
}

export function useVoiceStudio({ voiceTts, ttsHasUnsavedDraft }: UseVoiceStudioInput) {
  const { t } = useUiTranslation('inspector');

  const designMutation = useDesignVoiceTts();
  const savePresetMutation = useSaveVoiceTtsPreset();
  const deletePresetMutation = useDeleteVoiceTtsPreset();
  const updateConfigMutation = useUpdateAppConfig();

  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [instructions, setInstructions] = useState(DEFAULT_STUDIO_TEMPLATE.instruct);
  const [text, setText] = useState(DEFAULT_STUDIO_TEMPLATE.text);
  const [language, setLanguage] = useState<StudioLanguage>('Chinese');
  const [seedInput, setSeedInput] = useState('-1');

  const [generatedAudioBase64, setGeneratedAudioBase64] = useState('');
  const [generatedMimeType, setGeneratedMimeType] = useState('audio/wav');
  const [generatedLatencyMs, setGeneratedLatencyMs] = useState<number | null>(null);

  const [presetName, setPresetName] = useState(DEFAULT_STUDIO_TEMPLATE.presetName);
  const [emoMode, setEmoMode] = useState<'0' | '3'>('0');
  const [emoText, setEmoText] = useState('');

  const [editorFeedback, setEditorFeedback] = useState<VoiceFeedback | null>(null);
  const [listFeedback, setListFeedback] = useState<VoiceFeedback | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [pendingActivation, setPendingActivation] = useState<PendingActivation | null>(null);

  const mountedRef = useRef(true);

  const studioBaseUrl =
    voiceTts?.engine === 'openai-compatible' && voiceTts.baseUrl?.trim()
      ? voiceTts.baseUrl.trim()
      : OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL;

  const studioVoiceTtsConfig: VoiceTtsConfig = {
    ...defaultVoiceTtsConfig(),
    ...(voiceTts ?? {}),
    engine: 'openai-compatible',
    baseUrl: studioBaseUrl,
  };

  const status = useStudioStatus({ studioBaseUrl, studioVoiceTtsConfig });
  const presetAudio = useStudioPresetAudio({
    studioVoiceTtsConfig,
    setFeedback: setListFeedback,
  });
  const playingKey = presetAudio.playingKey;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function playAudio(
    key: string,
    audioBase64: string,
    mimeType: string,
    onError: (message: string) => void,
  ) {
    try {
      await playVoicePreview(key, audioBase64, mimeType || 'audio/wav');
    } catch (err) {
      if (mountedRef.current) onError(errorText(err));
    }
  }

  function handleTemplateSelect(templateId: string) {
    setSelectedTemplate(templateId);
    const template = STUDIO_TEMPLATES.find((item) => item.id === templateId);
    if (!template) return;
    setInstructions(template.instruct);
    setText(template.text);
    setPresetName(template.presetName);
    setEmoMode(template.emoMode === 3 ? '3' : '0');
    setEmoText(template.emoText);
    setEditorFeedback(null);
  }

  async function handleGenerateVoice() {
    setEditorFeedback(null);
    const cleanText = text.trim();
    const cleanInstruct = instructions.trim();
    if (!cleanText || !cleanInstruct) {
      setEditorFeedback({ ok: false, text: t('settings.voiceStudioGenerateMissing') });
      return;
    }
    const parsedSeed = Number.parseInt(seedInput.trim(), 10);
    const seed = Number.isFinite(parsedSeed) ? parsedSeed : -1;
    try {
      const res = await designMutation.mutateAsync({
        voiceTts: studioVoiceTtsConfig,
        text: cleanText,
        instructions: cleanInstruct,
        language,
        seed,
      });
      if (!mountedRef.current) return;
      if (!res.ok || !res.audioBase64) {
        setEditorFeedback({
          ok: false,
          text: res.message || t('settings.voiceStudioGenerateFailed'),
        });
        return;
      }
      setGeneratedAudioBase64(res.audioBase64);
      setGeneratedMimeType(res.mimeType || 'audio/wav');
      setGeneratedLatencyMs(res.latencyMs);
      setEditorFeedback({
        ok: true,
        text: t('settings.voiceStudioGeneratedOk', { ms: res.latencyMs }),
      });
      void playAudio('generated', res.audioBase64, res.mimeType || 'audio/wav', (message) =>
        setEditorFeedback({
          ok: false,
          text: t('settings.voicePlaybackFailed', { message }),
        }),
      );
    } catch (err) {
      if (mountedRef.current) {
        setEditorFeedback({ ok: false, text: errorMessage(err) });
      }
    }
  }

  function handleToggleGenerated() {
    if (!generatedAudioBase64) return;
    if (playingKey === 'generated') {
      stopVoicePreview();
      return;
    }
    void playAudio('generated', generatedAudioBase64, generatedMimeType, (message) =>
      setEditorFeedback({
        ok: false,
        text: t('settings.voicePlaybackFailed', { message }),
      }),
    );
  }

  function handleDownloadGenerated() {
    if (!generatedAudioBase64) return;
    const blob = base64ToBlob(generatedAudioBase64, generatedMimeType);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${(presetName.trim() || 'voice_design').replace(/\s+/g, '_')}.wav`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function writeActivePresetVoice(targetVoice: string) {
    const nextConfig: VoiceTtsConfig = {
      ...defaultVoiceTtsConfig(),
      ...(voiceTts ?? {}),
      engine: 'openai-compatible',
      baseUrl: studioBaseUrl,
      model: 'indextts-2.5',
      voice: targetVoice,
    };
    await updateConfigMutation.mutateAsync({ voiceTts: nextConfig });
    voiceTtsPlayer.clearCache();
  }

  async function runActivatePreset(name: string) {
    setListFeedback(null);
    try {
      await writeActivePresetVoice(name);
      if (!mountedRef.current) return;
      setListFeedback({
        ok: true,
        text: t('settings.voiceStudioActivated', { name }),
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setListFeedback({ ok: false, text: errorMessage(err) });
    }
  }

  function requestActivatePreset(name: string) {
    if (ttsHasUnsavedDraft) {
      setPendingActivation({ kind: 'preset', name });
      return;
    }
    void runActivatePreset(name);
  }

  async function runSavePreset(activateForChat: boolean) {
    setEditorFeedback(null);
    const targetName = presetName.trim();
    if (!generatedAudioBase64) {
      setEditorFeedback({ ok: false, text: t('settings.voiceStudioGeneratedMissing') });
      return;
    }
    if (!targetName) {
      setEditorFeedback({ ok: false, text: t('settings.voiceStudioMissingName') });
      return;
    }
    try {
      const saved = await savePresetMutation.mutateAsync({
        voiceTts: studioVoiceTtsConfig,
        name: targetName,
        audioBase64: generatedAudioBase64,
        emoMode: emoMode === '3' ? 3 : 0,
        emoText: emoMode === '3' ? emoText.trim() : '',
        emoWeight: 0.7,
      });
      if (!mountedRef.current) return;
      if (!saved.ok) {
        setEditorFeedback({
          ok: false,
          text: saved.message || t('settings.voiceStudioSaveFailed'),
        });
        return;
      }
      const finalName = saved.presetName || targetName;
      if (activateForChat) {
        await writeActivePresetVoice(finalName);
        if (!mountedRef.current) return;
        setEditorFeedback({
          ok: true,
          text: t('settings.voiceStudioSavedAndActive', { name: finalName }),
        });
      } else {
        setEditorFeedback({
          ok: true,
          text: t('settings.voiceStudioSavedOk', { name: finalName }),
        });
      }
      status.refreshStatus();
    } catch (err) {
      if (mountedRef.current) {
        setEditorFeedback({ ok: false, text: errorMessage(err) });
      }
    }
  }

  function requestSaveAndUse() {
    if (ttsHasUnsavedDraft && generatedAudioBase64 && presetName.trim()) {
      setPendingActivation({ kind: 'saveAndUse' });
      return;
    }
    void runSavePreset(true);
  }

  function handleConfirmActivation() {
    const pending = pendingActivation;
    setPendingActivation(null);
    if (!pending) return;
    if (pending.kind === 'preset') void runActivatePreset(pending.name);
    else void runSavePreset(true);
  }

  async function handleConfirmDelete() {
    const name = deleteTarget;
    if (!name) return;
    setListFeedback(null);
    try {
      const res = await deletePresetMutation.mutateAsync({
        voiceTts: studioVoiceTtsConfig,
        name,
      });
      if (!mountedRef.current) return;
      setDeleteTarget(null);
      if (!res.ok) {
        setListFeedback({
          ok: false,
          text: res.message || t('settings.voiceStudioDeleteFailed'),
        });
        return;
      }
      setListFeedback({
        ok: true,
        text: t('settings.voiceStudioDeletedOk', { name }),
      });
      status.refreshStatus();
    } catch (err) {
      if (!mountedRef.current) return;
      setDeleteTarget(null);
      setListFeedback({ ok: false, text: errorMessage(err) });
    }
  }

  const indexTtsPresets: VoiceTtsDiscoveryVoice[] = (status.discovery?.voices ?? []).filter(
    (item) => item.engine === 'indextts-2.5',
  );
  const activeChatVoice = voiceTts?.engine === 'openai-compatible' ? (voiceTts.voice ?? '') : '';

  return {
    discovery: status.discovery,
    indexTtsPresets,
    qwenOnline: status.discovery?.backends?.qwen3_tts?.online,
    indexTtsOnline: status.discovery?.backends?.indextts?.online,
    activeChatVoice,
    playingKey,
    refreshStatus: status.refreshStatus,
    statusPending: status.pending,
    statusError: status.errorText,
    listFeedback,
    audioBusy: presetAudio.audioBusy,
    testBusy: presetAudio.testBusy,
    activateBusy: updateConfigMutation.isPending,
    onListenPrompt: presetAudio.onListenPrompt,
    onTestIndexTts: presetAudio.onTestIndexTts,
    onUsePreset: requestActivatePreset,
    onRequestDelete: setDeleteTarget,
    editor: {
      selectedTemplate,
      instructions,
      text,
      language,
      seedInput,
      generatedAudioBase64,
      generatedLatencyMs,
      presetName,
      emoMode,
      emoText,
      playingGenerated: playingKey === 'generated',
      generating: designMutation.isPending,
      saving: savePresetMutation.isPending || updateConfigMutation.isPending,
      feedback: editorFeedback,
      onTemplateChange: handleTemplateSelect,
      onInstructionsChange: setInstructions,
      onTextChange: setText,
      onLanguageChange: setLanguage,
      onSeedChange: setSeedInput,
      onGenerate: () => void handleGenerateVoice(),
      onToggleGenerated: handleToggleGenerated,
      onDownload: handleDownloadGenerated,
      onPresetNameChange: setPresetName,
      onEmoModeChange: setEmoMode,
      onEmoTextChange: setEmoText,
      onSavePreset: () => void runSavePreset(false),
      onSaveAndUse: requestSaveAndUse,
    },
    deleteDialog: {
      presetName: deleteTarget,
      pending: deletePresetMutation.isPending,
      onCancel: () => setDeleteTarget(null),
      onConfirm: () => void handleConfirmDelete(),
    },
    activationDialog: {
      open: pendingActivation !== null,
      onCancel: () => setPendingActivation(null),
      onConfirm: handleConfirmActivation,
    },
  };
}
