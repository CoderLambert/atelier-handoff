/**
 * @file 封装桌面端麦克风录音与 16kHz 单声道 WAV 编码。
 * @implementation 使用 MediaRecorder 采集音频并在停止时通过 Web Audio API 重采样编码为 16-bit PCM WAV，兼容本地 vLLM/Whisper/FunASR 及云端 Gemini 接口。
 * @updated 2026-12-03T01:15:00-06:00
 */

export interface RecordedAudioPayload {
  audioBase64: string;
  mimeType: string;
}

export interface ActiveVoiceRecording {
  stop: () => Promise<RecordedAudioPayload>;
  cancel: () => void;
}

const TARGET_SAMPLE_RATE = 16_000;
const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  return PREFERRED_MIME_TYPES.find((mime) => MediaRecorder.isTypeSupported(mime));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function encodeMonoPcm16Wav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return new Uint8Array(buffer);
}

async function transcodeBlobToWav16k(blob: Blob): Promise<RecordedAudioPayload> {
  const AudioCtx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    const raw = new Uint8Array(await blob.arrayBuffer());
    return { audioBase64: bytesToBase64(raw), mimeType: blob.type || 'audio/webm' };
  }

  const audioCtx = new AudioCtx();
  try {
    const decoded = await audioCtx.decodeAudioData(await blob.arrayBuffer());
    const frameCount = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, frameCount, TARGET_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const wavBytes = encodeMonoPcm16Wav(rendered.getChannelData(0), TARGET_SAMPLE_RATE);
    return { audioBase64: bytesToBase64(wavBytes), mimeType: 'audio/wav' };
  } catch {
    const raw = new Uint8Array(await blob.arrayBuffer());
    return { audioBase64: bytesToBase64(raw), mimeType: blob.type || 'audio/webm' };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

export function isVoiceRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

export async function startVoiceRecording(): Promise<ActiveVoiceRecording> {
  if (!isVoiceRecordingSupported()) {
    throw new Error('VOICE_UNSUPPORTED');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const mimeType = pickRecorderMimeType();
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  let finished = false;

  const releaseTracks = () => {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  };

  recorder.addEventListener('dataavailable', (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  });

  recorder.start(250);

  return {
    cancel() {
      if (finished) return;
      finished = true;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // Ignore recorder state races during cancellation.
      }
      releaseTracks();
    },
    stop() {
      if (finished) return Promise.reject(new Error('VOICE_ALREADY_STOPPED'));
      finished = true;
      return new Promise<RecordedAudioPayload>((resolve, reject) => {
        recorder.addEventListener(
          'stop',
          () => {
            releaseTracks();
            const blob = new Blob(chunks, {
              type: recorder.mimeType || mimeType || 'audio/webm',
            });
            if (blob.size === 0) {
              reject(new Error('VOICE_EMPTY_RECORDING'));
              return;
            }
            void transcodeBlobToWav16k(blob).then(resolve, reject);
          },
          { once: true },
        );
        recorder.addEventListener(
          'error',
          () => {
            releaseTracks();
            reject(new Error('VOICE_RECORD_FAILED'));
          },
          { once: true },
        );
        try {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          } else {
            releaseTracks();
            reject(new Error('VOICE_EMPTY_RECORDING'));
          }
        } catch (cause) {
          releaseTracks();
          reject(cause);
        }
      });
    },
  };
}
