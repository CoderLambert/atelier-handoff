/**
 * @file 提供裸 PCM（audio/L16）音频封装为标准 44 字节 RIFF WAV 的纯工具函数。
 * @implementation 支持从 MIME 参数解析采样率并构造 PCM 16-bit 小端 WAV 头，供 Google Gemini TTS 返回裸 PCM 时复用。
 * @updated 2026-12-15T14:20:00+08:00
 */

export const DEFAULT_PCM_SAMPLE_RATE = 24_000;
export const DEFAULT_PCM_CHANNELS = 1;
export const DEFAULT_PCM_BITS_PER_SAMPLE = 16;

export function isRawPcmMimeType(mimeType: string): boolean {
  const normalized = mimeType.trim().toLowerCase();
  return (
    normalized.startsWith('audio/l16') ||
    normalized.startsWith('audio/pcm') ||
    normalized.startsWith('audio/x-pcm') ||
    normalized.startsWith('audio/linear16') ||
    normalized.startsWith('audio/raw') ||
    normalized.startsWith('audio/x-raw')
  );
}

export function detectAudioMimeFromBytes(
  buffer: Buffer,
): 'audio/wav' | 'audio/mpeg' | 'audio/ogg' | 'audio/flac' | 'audio/webm' | null {
  if (buffer.length >= 12) {
    if (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WAVE'
    ) {
      return 'audio/wav';
    }
  }
  if (buffer.length >= 4) {
    const head4 = buffer.subarray(0, 4).toString('ascii');
    if (head4 === 'OggS') return 'audio/ogg';
    if (head4 === 'fLaC') return 'audio/flac';
    if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
      return 'audio/webm';
    }
  }
  if (buffer.length >= 3 && buffer.subarray(0, 3).toString('ascii') === 'ID3') {
    return 'audio/mpeg';
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && ((buffer[1] ?? 0) & 0xe0) === 0xe0) {
    return 'audio/mpeg';
  }
  return null;
}

export function parseL16SampleRate(mimeType: string): number {
  const match = /(?:^|;\s*)rate=(\d+)/iu.exec(mimeType);
  if (!match) return DEFAULT_PCM_SAMPLE_RATE;
  const parsed = Number.parseInt(match[1] ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 8_000 || parsed > 192_000) {
    return DEFAULT_PCM_SAMPLE_RATE;
  }
  return parsed;
}

export function parseL16Channels(mimeType: string): number {
  const match = /(?:^|;\s*)channels=(\d+)/iu.exec(mimeType);
  if (!match) return DEFAULT_PCM_CHANNELS;
  const parsed = Number.parseInt(match[1] ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 2) {
    return DEFAULT_PCM_CHANNELS;
  }
  return parsed;
}

/**
 * Wraps raw little-endian PCM bytes with a standard 44-byte RIFF/WAVE header.
 */
export function wrapPcm16MonoToWav(
  pcmData: Buffer,
  sampleRate = DEFAULT_PCM_SAMPLE_RATE,
  channels = DEFAULT_PCM_CHANNELS,
  bitsPerSample = DEFAULT_PCM_BITS_PER_SAMPLE,
): Buffer {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // Subchunk1Size (PCM)
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]);
}
