/**
 * @file 提供语音设置页共享的试听播放器与 Base64 音频解码。
 * @implementation 维护模块级单一播放实例与订阅快照，播放前先停止全局 TTS 播放器，HTMLAudioElement 失败时回退 Web Audio，并释放 ObjectURL。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useSyncExternalStore } from 'react';
import {
  createWebAudioElement,
  stopVoiceTtsPlayback,
  type TtsAudioElementLike,
} from '@features/voice-tts';

type PreviewAudio = HTMLAudioElement | TtsAudioElementLike;

let playingKey: string | null = null;
let activeAudio: PreviewAudio | null = null;
let activeObjectUrl: string | null = null;
let generation = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function releaseAudio(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
}

export function stopVoicePreview(): void {
  generation += 1;
  releaseAudio();
  if (playingKey !== null) {
    playingKey = null;
    emit();
  }
}

export interface PlayVoicePreviewOptions {
  playbackRate?: number;
}

export async function playVoicePreview(
  key: string,
  base64: string,
  mimeType: string,
  options: PlayVoicePreviewOptions = {},
): Promise<void> {
  stopVoicePreview();
  const token = generation;
  stopVoiceTtsPlayback();
  const blob = base64ToBlob(base64, mimeType || 'audio/wav');
  const url = URL.createObjectURL(blob);
  activeObjectUrl = url;
  const element = new Audio(url);
  if (options.playbackRate) element.playbackRate = options.playbackRate;
  element.onended = () => {
    if (token === generation) stopVoicePreview();
  };
  activeAudio = element;
  playingKey = key;
  emit();
  try {
    await element.play();
  } catch (playError) {
    if (token !== generation) return;
    try {
      const webAudio = await createWebAudioElement(blob);
      if (token !== generation) return;
      if (options.playbackRate) webAudio.playbackRate = options.playbackRate;
      webAudio.onended = () => {
        if (token === generation) stopVoicePreview();
      };
      element.pause();
      activeAudio = webAudio;
      await webAudio.play();
    } catch {
      if (token === generation) stopVoicePreview();
      throw playError instanceof Error ? playError : new Error(String(playError));
    }
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): string | null {
  return playingKey;
}

export function useVoicePreviewKey(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
