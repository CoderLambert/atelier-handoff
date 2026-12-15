/**
 * @file 提供基于 Web Audio API（AudioContext）的语音播放回退实现与纯 TypeScript PCM WAV 解码器。
 * @implementation 当 Electron/Chromium 的 HTMLAudioElement 无法加载 blob: URL 或缺少媒体解码器时，直接通过 AudioContext 解码（优先纯 TS 解析标准 RIFF/WAVE PCM16，兼容 decodeAudioData）并播放。
 * @updated 2026-12-15T14:40:00+08:00
 */
import type { TtsAudioElementLike } from './types';

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

let sharedAudioContext: AudioContext | null = null;

function getSharedAudioContext(): AudioContext {
  if (typeof window === 'undefined') {
    throw new Error('AudioContext is unavailable outside browser runtime');
  }
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error('Web Audio API is not supported in this runtime');
  }
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioContextClass();
  }
  return sharedAudioContext;
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

export interface ParsedPcmWav {
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  audioFormat: number;
  dataOffset: number;
  dataLength: number;
}

/**
 * Parses a standard RIFF/WAVE PCM container header without relying on browser/FFmpeg codecs.
 */
export function parsePcmWavHeader(bytes: ArrayBuffer): ParsedPcmWav | null {
  if (bytes.byteLength < 44) return null;
  const view = new DataView(bytes);
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataLength = 0;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;
    if (chunkId === 'fmt ' && chunkSize >= 16 && bodyStart + 16 <= bytes.byteLength) {
      audioFormat = view.getUint16(bodyStart, true);
      channels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataLength = Math.min(chunkSize, bytes.byteLength - bodyStart);
      break;
    }
    const paddedSize = chunkSize + (chunkSize % 2);
    offset = bodyStart + paddedSize;
  }

  if (
    (audioFormat !== 1 && audioFormat !== 3) ||
    channels < 1 ||
    channels > 2 ||
    sampleRate < 8000 ||
    sampleRate > 192000 ||
    dataOffset < 0 ||
    dataLength <= 0
  ) {
    return null;
  }
  if (audioFormat === 1 && bitsPerSample !== 16 && bitsPerSample !== 8) {
    return null;
  }
  if (audioFormat === 3 && bitsPerSample !== 32) {
    return null;
  }

  return {
    channels,
    sampleRate,
    bitsPerSample,
    audioFormat,
    dataOffset,
    dataLength,
  };
}

function decodePcmWavToAudioBuffer(ctx: AudioContext, bytes: ArrayBuffer): AudioBuffer | null {
  const header = parsePcmWavHeader(bytes);
  if (!header) return null;
  const bytesPerSample = header.bitsPerSample / 8;
  const blockAlign = header.channels * bytesPerSample;
  const frameCount = Math.floor(header.dataLength / blockAlign);
  if (frameCount <= 0) return null;

  const buffer = ctx.createBuffer(header.channels, frameCount, header.sampleRate);
  const view = new DataView(bytes, header.dataOffset, frameCount * blockAlign);

  for (let ch = 0; ch < header.channels; ch += 1) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < frameCount; i += 1) {
      const samplePos = i * blockAlign + ch * bytesPerSample;
      if (header.audioFormat === 3 && header.bitsPerSample === 32) {
        channelData[i] = Math.max(-1, Math.min(1, view.getFloat32(samplePos, true)));
      } else if (header.bitsPerSample === 16) {
        channelData[i] = view.getInt16(samplePos, true) / 32768;
      } else {
        channelData[i] = (view.getUint8(samplePos) - 128) / 128;
      }
    }
  }
  return buffer;
}

export async function readBlobMagicHex(blob: Blob, maxBytes = 12): Promise<string> {
  try {
    const slice = await blob.slice(0, maxBytes).arrayBuffer();
    return Array.from(new Uint8Array(slice))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

export async function createWebAudioElement(blob: Blob): Promise<TtsAudioElementLike> {
  const ctx = getSharedAudioContext();
  const bytes = await blob.arrayBuffer();
  const audioBuffer =
    decodePcmWavToAudioBuffer(ctx, bytes) ?? (await ctx.decodeAudioData(bytes.slice(0)));

  let source: AudioBufferSourceNode | null = null;
  let rate = 1.0;
  let offsetSeconds = 0;
  let startedAtCtxTime = 0;
  let playing = false;
  let endedHandler: (() => void) | null = null;
  let errorHandler: (() => void) | null = null;

  function stopSource(updateOffset: boolean) {
    if (!source) return;
    const active = source;
    source = null;
    active.onended = null;
    if (updateOffset && playing) {
      const elapsed = Math.max(0, ctx.currentTime - startedAtCtxTime) * rate;
      offsetSeconds = Math.min(audioBuffer.duration, offsetSeconds + elapsed);
    }
    playing = false;
    try {
      active.stop();
    } catch {
      // Ignore if already stopped.
    }
    try {
      active.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
  }

  return {
    get playbackRate() {
      return rate;
    },
    set playbackRate(value: number) {
      const next = Number.isFinite(value) && value > 0 ? value : 1.0;
      if (playing && source) {
        const elapsed = Math.max(0, ctx.currentTime - startedAtCtxTime) * rate;
        offsetSeconds = Math.min(audioBuffer.duration, offsetSeconds + elapsed);
        startedAtCtxTime = ctx.currentTime;
        source.playbackRate.setValueAtTime(next, ctx.currentTime);
      }
      rate = next;
    },
    get currentTime() {
      if (playing) {
        const elapsed = Math.max(0, ctx.currentTime - startedAtCtxTime) * rate;
        return Math.min(audioBuffer.duration, offsetSeconds + elapsed);
      }
      return offsetSeconds;
    },
    set currentTime(value: number) {
      offsetSeconds = Math.max(0, Math.min(audioBuffer.duration, value));
      if (playing) {
        stopSource(false);
      }
    },
    src: 'webaudio://tts-buffer',
    get onended() {
      return endedHandler;
    },
    set onended(handler: (() => void) | null) {
      endedHandler = handler;
    },
    get onerror() {
      return errorHandler;
    },
    set onerror(handler: (() => void) | null) {
      errorHandler = handler;
    },
    async play() {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      stopSource(false);
      if (offsetSeconds >= audioBuffer.duration) {
        offsetSeconds = 0;
      }
      const nextSource = ctx.createBufferSource();
      nextSource.buffer = audioBuffer;
      nextSource.playbackRate.value = rate;
      nextSource.connect(ctx.destination);
      source = nextSource;
      startedAtCtxTime = ctx.currentTime;
      playing = true;
      nextSource.onended = () => {
        if (source !== nextSource) return;
        source = null;
        playing = false;
        offsetSeconds = audioBuffer.duration;
        endedHandler?.();
      };
      nextSource.start(0, offsetSeconds);
    },
    pause() {
      stopSource(true);
    },
  };
}
