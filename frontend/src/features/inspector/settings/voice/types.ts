/**
 * @file 定义语音设置子视图与页内反馈状态的共享类型。
 * @implementation 供语音设置面板、播报设置、音色工作台和语音识别面板统一引用，避免各模块重复声明。
 * @updated 2026-12-16T12:00:00+08:00
 */
export type VoiceSettingsView = 'tts' | 'studio' | 'stt';

export type FeedbackTone = 'success' | 'error' | 'warning' | 'muted';

export interface InlineFeedback {
  tone: FeedbackTone;
  stale: boolean;
  text: string;
}

export interface VoiceFeedback {
  ok: boolean;
  text: string;
}
