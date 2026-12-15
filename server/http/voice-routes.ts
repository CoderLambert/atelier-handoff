/**
 * @file 注册桌面端与通用场景的语音转文字（STT）与语音播报（TTS）HTTP 接口。
 * @implementation 校验音频或文本负载并委托 server/modules/voice 执行多协议转写或合成，直接返回二进制音频流并支持客户端断开取消。
 * @updated 2026-12-15T12:15:00+08:00
 */
import { voiceTranscribeRequestSchema, voiceTtsSynthesizeRequestSchema } from '#shared/voice.js';
import { synthesizeSpeech, transcribeAudio } from '#server/modules/voice/index.js';
import type { Store } from '../store.js';
import { body } from './body.js';
import { withClientDisconnect } from './disconnect.js';
import { json } from './response.js';
import type { RouteHandler } from './types.js';

const MAX_AUDIO_BODY_BYTES = 10_000_000;
const MAX_TTS_BODY_BYTES = 64_000;

export function createVoiceRoutes(store: Store): RouteHandler {
  return ({ req, res, method, parts }) => {
    if (method !== 'POST' || parts.length !== 3 || parts[0] !== 'api' || parts[1] !== 'voice') {
      return false;
    }

    if (parts[2] === 'transcribe') {
      return withClientDisconnect(res, async (signal) => {
        const parsed = voiceTranscribeRequestSchema.parse(await body(req, MAX_AUDIO_BODY_BYTES));
        signal.throwIfAborted();
        const result = await transcribeAudio(store, parsed);
        signal.throwIfAborted();
        return json(res, result);
      });
    }

    if (parts[2] === 'synthesize') {
      return withClientDisconnect(res, async (signal) => {
        const parsed = voiceTtsSynthesizeRequestSchema.parse(await body(req, MAX_TTS_BODY_BYTES));
        signal.throwIfAborted();
        const result = await synthesizeSpeech(store, parsed, { signal });
        signal.throwIfAborted();
        res.writeHead(200, {
          'Content-Type': result.mimeType,
          'Content-Length': String(result.audio.byteLength),
          'Cache-Control': 'no-store',
          'X-Voice-Tts-Engine': result.engine,
          'X-Voice-Tts-Model': result.model,
        });
        res.end(result.audio);
        return true;
      });
    }

    return false;
  };
}
