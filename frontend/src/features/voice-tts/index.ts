/**
 * @file 语音播报（TTS）前端功能模块公共入口。
 * @implementation 统一导出全局单例播放器、错误归类器、React 状态 Hook、朗读按钮、迷你播放条、自动播报守卫、顶栏静音按钮与实时完成通知函数。
 * @updated 2026-12-16T00:38:00+08:00
 */
export { AutoTtsMuteToggle } from './auto-mute-button';
export {
  notifyLiveRunFinished,
  subscribeLiveRunFinished,
  type LiveRunFinishedEvent,
} from './live-events';
export { TtsMiniPlayerBar } from './mini-player-bar';
export { ReadAloudButton } from './read-aloud-button';
export {
  TTS_ERROR_DESCRIPTORS,
  TTS_ERROR_MESSAGE_KEY,
  classifyTtsError,
  getTtsErrorDescriptor,
  type TtsErrorCode,
  type TtsErrorDescriptor,
} from './tts-error';
export {
  TTS_SPEED_STEPS,
  createVoiceTtsPlayer,
  stopVoiceTtsPlayback,
  useVoiceTtsState,
  voiceTtsPlayer,
  type VoiceTtsPlayer,
} from './tts-player';
export type {
  TtsAudioElementLike,
  TtsPlayRequest,
  TtsPlaybackState,
  TtsPlaybackStatus,
  TtsSynthesizeFn,
  TtsUrlApi,
  VoiceTtsPlayerDeps,
} from './types';
export { shouldTriggerAutoTts, useAutoTts, type AutoTtsGuardInput } from './use-auto-tts';
export { createWebAudioElement } from './web-audio-playback';
