/**
 * @file voice 领域模块根出口。
 * @implementation 显式命名导出 STT 转写、TTS 合成、Voice Studio 与 WAV 音频封装公共接口，禁止 export *。
 * @updated 2026-12-26T13:25:00Z
 */
export {
  isVoiceSttCompatibleProvider,
  listVoiceSttProviders,
  resolveVoiceSttTarget,
  sttProtocolForProvider,
  type ResolvedVoiceSttTarget,
  type VoiceSttProviderEntry,
  type VoiceSttWireProtocol,
} from './stt/target-resolver.js';
export {
  testVoiceSttConnection,
  transcribeAudio,
  type VoiceTranscribeInput,
  type VoiceTranscribeResult,
} from './stt/transcribe.js';
export {
  isVoiceTtsCompatibleProvider,
  listVoiceTtsProviders,
  resolveVoiceTtsTarget,
  ttsEngineForProvider,
  type ResolvedVoiceTtsTarget,
  type VoiceTtsProviderEntry,
} from './tts/target-resolver.js';
export {
  synthesizeSpeech,
  testVoiceTtsConnection,
  type VoiceSynthesizeResult,
} from './tts/synthesize.js';
export {
  deleteVoiceTtsPreset,
  designVoiceTts,
  discoverVoiceTtsCapabilities,
  getVoiceTtsPresetAudio,
  saveVoiceTtsPreset,
} from './tts/studio.js';
export {
  detectAudioMimeFromBytes,
  isRawPcmMimeType,
  parseL16SampleRate,
  wrapPcm16MonoToWav,
} from './wav.js';
