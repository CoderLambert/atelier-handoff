/**
 * @file 提供设置页「语音」分区的角色音色工作台卡片，串联 Qwen3-TTS 音色设计与 IndexTTS 2.5 角色预设库。
 * @implementation 支持自然语言设计并试听新音色、一键保存为 IndexTTS 预设并切换为聊天朗读音色、实时查看双模型在线状态及管理/试听/实测已有预设。
 * @updated 2026-12-15T23:50:00+08:00
 */
import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  defaultVoiceTtsConfig,
  OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL,
  type VoiceTtsConfig,
  type VoiceTtsDiscoveryResult,
  type VoiceTtsDiscoveryVoice,
} from '@shared/types';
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
import { Textarea } from '@components/ui/textarea';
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
import { useDeleteVoiceTtsPreset } from '@/use-query/settings/use-delete-voice-tts-preset';
import { useDesignVoiceTts } from '@/use-query/settings/use-design-voice-tts';
import { useSaveVoiceTtsPreset } from '@/use-query/settings/use-save-voice-tts-preset';
import { useVoiceTtsPresetAudio } from '@/use-query/settings/use-voice-tts-preset-audio';

interface StudioTemplate {
  id: string;
  labelKey:
    | 'settings.voiceStudioTplCharmingFemale'
    | 'settings.voiceStudioTplNarrator'
    | 'settings.voiceStudioTplChenPingan'
    | 'settings.voiceStudioTplNingYao'
    | 'settings.voiceStudioTplQiJingchun'
    | 'settings.voiceStudioTplAliang'
    | 'settings.voiceStudioTplLuchen';
  presetName: string;
  instruct: string;
  text: string;
  emoMode: number;
  emoText: string;
}

const DEFAULT_STUDIO_TEMPLATE: StudioTemplate = {
  id: 'charming_female',
  labelKey: 'settings.voiceStudioTplCharmingFemale',
  presetName: '御姐_性感魅惑',
  instruct:
    '成熟女性声音，嗓音低柔磁性、带着慵懒气声与几分魅惑笑意，感情细腻丰富，语速偏慢而富有层次感。',
  text: '夜色还早呢，急着走什么呀？坐下来陪我喝完这杯茶，你想听的故事，我慢慢讲给你听。',
  emoMode: 0,
  emoText: '',
};

const STUDIO_TEMPLATES: readonly StudioTemplate[] = [
  DEFAULT_STUDIO_TEMPLATE,
  {
    id: 'narrator',
    labelKey: 'settings.voiceStudioTplNarrator',
    presetName: '剑来_01_旁白_说书叙事',
    instruct:
      '沉稳厚重的青年或中年男声，有声书说书质感，咬字清晰有颗粒感，语速不疾不徐，带着历史沧桑感与故事代入感。',
    text: '天地浩然，一剑开山。骊珠洞天三十六巷，故事便从那年春风吹过泥瓶巷开始。',
    emoMode: 0,
    emoText: '',
  },
  {
    id: 'chen_pingan',
    labelKey: 'settings.voiceStudioTplChenPingan',
    presetName: '剑来_02_陈平安_问剑',
    instruct:
      '清朗干脆的青年男声，声音质朴扎实而不轻飘，透着一股倔强与不卑不亢的坚定，语速平稳，字字落地有声。',
    text: '你既然要讲道理，那我陈平安今天便站在剑气长城上，一剑一剑跟你讲个明白。',
    emoMode: 3,
    emoText: '平静坚定、不卑不亢',
  },
  {
    id: 'ning_yao',
    labelKey: 'settings.voiceStudioTplNingYao',
    presetName: '剑来_03_宁姚_剑修少女',
    instruct:
      '清冷利落的少女女声，音色偏亮偏脆，说话言简意赅，尾音收得干脆果断，隐约带着几分冷傲与剑气锋芒。',
    text: '少废话，剑修出剑哪有那么多弯弯绕绕，不服气就拔剑打过再说。',
    emoMode: 0,
    emoText: '',
  },
  {
    id: 'qi_jingchun',
    labelKey: 'settings.voiceStudioTplQiJingchun',
    presetName: '剑来_04_齐静春_先生温润',
    instruct:
      '温润如玉的儒雅青年男声，气口柔和松弛，语速偏慢而从容，带着读书人的宽厚、悲悯与春风化雨般的笃定。',
    text: '天下道理，终究讲究一个心安。遇事不决，可问春风，春风不语，即随本心。',
    emoMode: 0,
    emoText: '',
  },
  {
    id: 'aliang',
    labelKey: 'settings.voiceStudioTplAliang',
    presetName: '剑来_06_阿良_江湖剑客',
    instruct:
      '潇洒不羁的江湖青年男剑客声音，声线明亮松弛，语速略快带点漫不经心的调侃与坏笑，透着狡黠与十足的自信豪气。',
    text: '哎呀，可别误会，我叫阿良，善良的良嘛！这天下剑法千千万，真要讲起道理来，还是我这把剑最合你心意。',
    emoMode: 3,
    emoText: '潇洒不羁、带点坏笑、戏谑狡黠又漫不经心',
  },
  {
    id: 'luchen',
    labelKey: 'settings.voiceStudioTplLuchen',
    presetName: '剑来_10_陆沉_跳脱道人',
    instruct:
      '跳脱话痨的青年男声，语调轻快多变、眉飞色舞，带着吊儿郎当和故弄玄虚的戏谑感，尾音常有灵动的拖腔与笑意。',
    text: '哎哟，福生无量天尊！贫道掐指一算哪，你今日印堂发亮，这桩买卖合该请我喝一壶上好的青梅酒才是！',
    emoMode: 3,
    emoText: '吊儿郎当、故弄玄虚、眉飞色舞又带着笑意',
  },
];

const STUDIO_LANGUAGES = ['Chinese', 'Auto', 'English', 'Japanese'] as const;

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function VoiceStudioCard({ voiceTts }: { voiceTts?: VoiceTtsConfig }) {
  const { t } = useUiTranslation('inspector');
  const { locale } = useUiLanguage();
  const id = useId();

  const discoverMutation = useDiscoverVoiceTts();
  const designMutation = useDesignVoiceTts();
  const savePresetMutation = useSaveVoiceTtsPreset();
  const presetAudioMutation = useVoiceTtsPresetAudio();
  const deletePresetMutation = useDeleteVoiceTtsPreset();
  const testIndexTtsMutation = useTestVoiceTts();
  const updateConfigMutation = useUpdateAppConfig();

  const [discovery, setDiscovery] = useState<VoiceTtsDiscoveryResult | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [instructions, setInstructions] = useState(DEFAULT_STUDIO_TEMPLATE.instruct);
  const [text, setText] = useState(DEFAULT_STUDIO_TEMPLATE.text);
  const [language, setLanguage] = useState<string>('Chinese');
  const [seedInput, setSeedInput] = useState('-1');

  const [generatedAudioBase64, setGeneratedAudioBase64] = useState('');
  const [generatedMimeType, setGeneratedMimeType] = useState('audio/wav');
  const [generatedLatencyMs, setGeneratedLatencyMs] = useState<number | null>(null);

  const [presetName, setPresetName] = useState(DEFAULT_STUDIO_TEMPLATE.presetName);
  const [emoMode, setEmoMode] = useState<'0' | '3'>('0');
  const [emoText, setEmoText] = useState('');

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [confirmDeleteName, setConfirmDeleteName] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | TtsAudioElementLike | null>(null);
  const objectUrlRef = useRef<string | null>(null);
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

  function stopAudio() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setPlayingKey(null);
  }

  async function playBase64Audio(key: string, audioBase64: string, mimeType: string) {
    if (playingKey === key) {
      stopAudio();
      return;
    }
    stopVoiceTtsPlayback();
    stopAudio();
    const blob = base64ToBlob(audioBase64, mimeType || 'audio/wav');
    const url = URL.createObjectURL(blob);
    objectUrlRef.current = url;
    const audio = new Audio(url);
    audio.onended = () => stopAudio();
    audioRef.current = audio;
    setPlayingKey(key);
    try {
      await audio.play();
    } catch (err) {
      try {
        const webAudio = await createWebAudioElement(blob);
        if (!mountedRef.current) return;
        webAudio.onended = () => stopAudio();
        audioRef.current = webAudio;
        await webAudio.play();
      } catch {
        stopAudio();
        const msg = err instanceof Error ? err.message : String(err);
        setFeedback({ ok: false, text: `试听播放失败：${msg}` });
      }
    }
  }

  async function refreshStatus() {
    try {
      const res = await discoverMutation.mutateAsync({ voiceTts: studioVoiceTtsConfig });
      if (!mountedRef.current) return;
      setDiscovery(res);
    } catch {
      // Handled via discovery state / error display.
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    void refreshStatus();
    return () => {
      mountedRef.current = false;
      stopAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studioBaseUrl]);

  function handleTemplateSelect(tplId: string) {
    setSelectedTemplate(tplId);
    const tpl = STUDIO_TEMPLATES.find((item) => item.id === tplId);
    if (!tpl) return;
    setInstructions(tpl.instruct);
    setText(tpl.text);
    setPresetName(tpl.presetName);
    setEmoMode(tpl.emoMode === 3 ? '3' : '0');
    setEmoText(tpl.emoText);
    setFeedback(null);
  }

  async function handleGenerateVoice() {
    setFeedback(null);
    const cleanText = text.trim();
    const cleanInstruct = instructions.trim();
    if (!cleanText || !cleanInstruct) {
      setFeedback({ ok: false, text: '请先填写角色音色描述与试听台词。' });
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
        setFeedback({ ok: false, text: res.message || '音色生成失败。' });
        return;
      }
      setGeneratedAudioBase64(res.audioBase64);
      setGeneratedMimeType(res.mimeType || 'audio/wav');
      setGeneratedLatencyMs(res.latencyMs);
      setFeedback({
        ok: true,
        text: t('settings.voiceStudioGeneratedOk', { ms: res.latencyMs }),
      });
      void playBase64Audio('generated', res.audioBase64, res.mimeType || 'audio/wav');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ ok: false, text: msg });
    }
  }

  function handleDownloadGenerated() {
    if (!generatedAudioBase64) return;
    const blob = base64ToBlob(generatedAudioBase64, generatedMimeType);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(presetName.trim() || 'voice_design').replace(/\s+/g, '_')}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleSavePreset(activateForChat: boolean) {
    setFeedback(null);
    const targetName = presetName.trim();
    if (!generatedAudioBase64) {
      setFeedback({ ok: false, text: '请先点击「设计并生成声音」试听后再保存。' });
      return;
    }
    if (!targetName) {
      setFeedback({ ok: false, text: '请输入要保存的 IndexTTS 预设名称。' });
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
        setFeedback({ ok: false, text: saved.message || '保存预设失败。' });
        return;
      }
      const finalName = saved.presetName || targetName;
      if (activateForChat) {
        await activatePresetForChat(finalName);
        if (!mountedRef.current) return;
        setFeedback({
          ok: true,
          text: t('settings.voiceStudioSavedAndActive', { name: finalName }),
        });
      } else {
        setFeedback({
          ok: true,
          text: t('settings.voiceStudioSavedOk', { name: finalName }),
        });
      }
      await refreshStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ ok: false, text: msg });
    }
  }

  async function activatePresetForChat(targetVoice: string) {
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

  async function handleListenPresetPrompt(name: string) {
    const key = `prompt:${name}`;
    if (playingKey === key) {
      stopAudio();
      return;
    }
    setFeedback(null);
    try {
      const res = await presetAudioMutation.mutateAsync({
        voiceTts: studioVoiceTtsConfig,
        name,
      });
      if (!mountedRef.current) return;
      if (!res.ok || !res.audioBase64) {
        setFeedback({ ok: false, text: res.message || '读取预设底声失败。' });
        return;
      }
      await playBase64Audio(key, res.audioBase64, res.mimeType || 'audio/wav');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ ok: false, text: msg });
    }
  }

  async function handleTestPresetWithIndexTts(name: string) {
    const key = `indextts:${name}`;
    if (playingKey === key) {
      stopAudio();
      return;
    }
    setFeedback(null);
    try {
      const res = await testIndexTtsMutation.mutateAsync({
        voiceTts: {
          ...studioVoiceTtsConfig,
          model: 'indextts-2.5',
          voice: name,
        },
        locale,
      });
      if (!mountedRef.current) return;
      if (!res.ok || !res.audioBase64) {
        setFeedback({ ok: false, text: res.message || 'IndexTTS 实测失败。' });
        return;
      }
      setFeedback({
        ok: true,
        text: `IndexTTS 2.5 实测「${name}」成功（${res.latencyMs} ms）`,
      });
      await playBase64Audio(key, res.audioBase64, res.mimeType || 'audio/mpeg');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ ok: false, text: msg });
    }
  }

  async function handleDeletePreset(name: string) {
    if (confirmDeleteName !== name) {
      setConfirmDeleteName(name);
      return;
    }
    setConfirmDeleteName(null);
    setFeedback(null);
    try {
      const res = await deletePresetMutation.mutateAsync({
        voiceTts: studioVoiceTtsConfig,
        name,
      });
      if (!mountedRef.current) return;
      if (!res.ok) {
        setFeedback({ ok: false, text: res.message || '删除预设失败。' });
        return;
      }
      setFeedback({ ok: true, text: `已删除预设「${name}」` });
      await refreshStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ ok: false, text: msg });
    }
  }

  const indexTtsPresets: VoiceTtsDiscoveryVoice[] = (discovery?.voices ?? []).filter(
    (v) => v.engine === 'indextts-2.5',
  );
  const qwenOnline = discovery?.backends?.qwen3_tts?.online;
  const indexTtsOnline = discovery?.backends?.indextts?.online;
  const activeChatVoice = voiceTts?.engine === 'openai-compatible' ? (voiceTts.voice ?? '') : '';

  return (
    <div className="settings-form">
      <fieldset className="settings-form-section">
        <legend>{t('settings.voiceStudioSectionTitle')}</legend>
        <p className="settings-section-description m-0">{t('settings.voiceStudioHint')}</p>

        {/* 双模型连接状态栏 */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/50 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant={qwenOnline ? 'secondary' : 'outline'}>
              {t('settings.voiceStudioQwenBadge', {
                status: qwenOnline
                  ? t('settings.voiceStudioBackendOnline')
                  : t('settings.voiceStudioBackendOffline'),
              })}
            </Badge>
            <Badge variant={indexTtsOnline ? 'secondary' : 'outline'}>
              {t('settings.voiceStudioIndexTtsBadge', {
                status: indexTtsOnline
                  ? t('settings.voiceStudioBackendOnline')
                  : t('settings.voiceStudioBackendOffline'),
              })}
            </Badge>
            {discovery?.gpu?.memory_used_mib && discovery.gpu.memory_total_mib ? (
              <span className="text-muted-foreground">
                {t('settings.voiceStudioVramBadge', {
                  used: discovery.gpu.memory_used_mib,
                  total: discovery.gpu.memory_total_mib,
                })}
              </span>
            ) : null}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refreshStatus()}
            disabled={discoverMutation.isPending}
          >
            {discoverMutation.isPending ? (
              <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
            ) : (
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
            )}
            {t('settings.voiceStudioRefreshStatus')}
          </Button>
        </div>

        {/* 区块 1: Qwen3-TTS 音色设计与试听 */}
        <div className="mt-4 flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-tpl`} className="text-xs font-medium text-foreground">
                {t('settings.voiceStudioTemplateLabel')}
              </label>
              <Select value={selectedTemplate} onValueChange={handleTemplateSelect}>
                <SelectTrigger id={`${id}-tpl`} className="w-full min-w-0">
                  <SelectValue placeholder={t('settings.voiceStudioTemplatePlaceholder')} />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    {STUDIO_TEMPLATES.map((tpl) => (
                      <SelectItem key={tpl.id} value={tpl.id}>
                        {t(tpl.labelKey)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-lang`} className="text-xs font-medium text-foreground">
                  {t('settings.voiceTtsLanguageLabel')}
                </label>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger id={`${id}-lang`} className="w-full min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectGroup>
                      {STUDIO_LANGUAGES.map((lang) => (
                        <SelectItem key={lang} value={lang}>
                          {lang}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-seed`} className="text-xs font-medium text-foreground">
                  {t('settings.voiceStudioSeedLabel')}
                </label>
                <Input
                  id={`${id}-seed`}
                  className="field settings-input"
                  value={seedInput}
                  onChange={(e) => setSeedInput(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-instruct`} className="text-xs font-medium text-foreground">
              {t('settings.voiceStudioInstructLabel')}
            </label>
            <Textarea
              id={`${id}-instruct`}
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={t('settings.voiceStudioInstructPlaceholder')}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-text`} className="text-xs font-medium text-foreground">
              {t('settings.voiceStudioTextLabel')}
            </label>
            <Textarea
              id={`${id}-text`}
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('settings.voiceStudioTextPlaceholder')}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => void handleGenerateVoice()}
              disabled={designMutation.isPending}
            >
              {designMutation.isPending ? (
                <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
              ) : (
                <Sparkles data-icon="inline-start" aria-hidden="true" />
              )}
              {designMutation.isPending
                ? t('settings.voiceStudioGenerating')
                : t('settings.voiceStudioGenerate')}
            </Button>

            {generatedAudioBase64 ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void playBase64Audio('generated', generatedAudioBase64, generatedMimeType)
                  }
                >
                  {playingKey === 'generated' ? (
                    <Square data-icon="inline-start" aria-hidden="true" />
                  ) : (
                    <Play data-icon="inline-start" aria-hidden="true" />
                  )}
                  {playingKey === 'generated'
                    ? t('settings.voiceStudioStop')
                    : t('settings.voiceStudioPlay')}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleDownloadGenerated}>
                  <Download data-icon="inline-start" aria-hidden="true" />
                  {t('settings.voiceStudioDownload')}
                </Button>
                {generatedLatencyMs !== null ? (
                  <span className="text-xs text-muted-foreground">
                    {t('settings.voiceStudioLatencyMs', { ms: generatedLatencyMs })}
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        {/* 区块 2: 一键保存为 IndexTTS 2.5 预设并启用 */}
        <div className="mt-4 flex flex-col gap-3 rounded-md border border-border bg-background/40 p-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-preset-name`} className="text-xs font-medium text-foreground">
                {t('settings.voiceStudioPresetNameLabel')}
              </label>
              <Input
                id={`${id}-preset-name`}
                className="field settings-input"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder={t('settings.voiceStudioPresetNamePlaceholder')}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-emo-mode`} className="text-xs font-medium text-foreground">
                {t('settings.voiceStudioEmoModeLabel')}
              </label>
              <Select value={emoMode} onValueChange={(v) => setEmoMode(v as '0' | '3')}>
                <SelectTrigger id={`${id}-emo-mode`} className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    <SelectItem value="0">{t('settings.voiceStudioEmoModeSpeaker')}</SelectItem>
                    <SelectItem value="3">{t('settings.voiceStudioEmoModeText')}</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-emo-text`} className="text-xs font-medium text-foreground">
                {t('settings.voiceStudioEmoTextLabel')}
              </label>
              <Input
                id={`${id}-emo-text`}
                className="field settings-input"
                value={emoText}
                onChange={(e) => setEmoText(e.target.value)}
                placeholder={t('settings.voiceStudioEmoTextPlaceholder')}
                disabled={emoMode !== '3'}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleSavePreset(false)}
              disabled={
                !generatedAudioBase64 ||
                savePresetMutation.isPending ||
                updateConfigMutation.isPending
              }
            >
              {savePresetMutation.isPending ? (
                <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
              ) : (
                <Save data-icon="inline-start" aria-hidden="true" />
              )}
              {savePresetMutation.isPending
                ? t('settings.voiceStudioSaving')
                : t('settings.voiceStudioSavePreset')}
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => void handleSavePreset(true)}
              disabled={
                !generatedAudioBase64 ||
                savePresetMutation.isPending ||
                updateConfigMutation.isPending
              }
            >
              <Volume2 data-icon="inline-start" aria-hidden="true" />
              {t('settings.voiceStudioSaveAndUse')}
            </Button>
          </div>
        </div>

        {feedback ? (
          <div
            className={
              feedback.ok
                ? 'mt-3 flex items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs text-foreground'
                : 'mt-3 flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive'
            }
            role={feedback.ok ? 'status' : 'alert'}
            aria-live="polite"
          >
            {feedback.ok ? (
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
        ) : null}

        {/* 区块 3: 已保存的 IndexTTS 预设列表 */}
        <div className="mt-4 flex flex-col gap-2">
          <div className="text-xs font-medium text-foreground">
            {t('settings.voiceStudioPresetListTitle', { count: indexTtsPresets.length })}
          </div>

          {indexTtsPresets.length === 0 ? (
            <p className="m-0 text-xs text-muted-foreground">
              {t('settings.voiceStudioPresetEmpty')}
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-border rounded-md border border-border bg-background/40">
              {indexTtsPresets.map((preset) => {
                const isActive = activeChatVoice === preset.id;
                const promptKey = `prompt:${preset.id}`;
                const testKey = `indextts:${preset.id}`;
                return (
                  <div
                    key={preset.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-xs font-medium text-foreground">
                        {preset.name}
                      </span>
                      {isActive ? (
                        <Badge variant="secondary">{t('settings.voiceStudioActivePreset')}</Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleListenPresetPrompt(preset.id)}
                        disabled={presetAudioMutation.isPending}
                      >
                        {playingKey === promptKey ? (
                          <Square data-icon="inline-start" aria-hidden="true" />
                        ) : (
                          <Play data-icon="inline-start" aria-hidden="true" />
                        )}
                        {t('settings.voiceStudioListenPrompt')}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleTestPresetWithIndexTts(preset.id)}
                        disabled={testIndexTtsMutation.isPending}
                      >
                        {playingKey === testKey ? (
                          <Square data-icon="inline-start" aria-hidden="true" />
                        ) : (
                          <Volume2 data-icon="inline-start" aria-hidden="true" />
                        )}
                        {t('settings.voiceStudioTestIndexTts')}
                      </Button>

                      <Button
                        type="button"
                        variant={isActive ? 'secondary' : 'outline'}
                        size="sm"
                        onClick={() => {
                          setFeedback(null);
                          void activatePresetForChat(preset.id).then(() => {
                            if (mountedRef.current) {
                              setFeedback({
                                ok: true,
                                text: `已将聊天朗读音色切换为「${preset.id}」（IndexTTS 2.5）`,
                              });
                            }
                          });
                        }}
                        disabled={updateConfigMutation.isPending}
                      >
                        {isActive
                          ? t('settings.voiceStudioActivePreset')
                          : t('settings.voiceStudioUsePreset')}
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`${t('settings.voiceStudioDeletePreset')} ${preset.id}`}
                        onClick={() => void handleDeletePreset(preset.id)}
                        disabled={deletePresetMutation.isPending}
                      >
                        <Trash2 data-icon="inline-start" aria-hidden="true" />
                        {confirmDeleteName === preset.id
                          ? t('settings.voiceStudioDeleteConfirm')
                          : t('settings.voiceStudioDeletePreset')}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </fieldset>
    </div>
  );
}
