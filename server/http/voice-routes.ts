/**
 * @file 注册桌面端与通用场景的语音转文字 HTTP 接口。
 * @implementation 校验音频负载并委托 server/modules/voice/transcribe.ts 执行多协议识别，支持客户端取消中断。
 * @updated 2026-12-03T01:15:00-06:00
 */
import { voiceTranscribeRequestSchema } from '../../shared/voice.js';
import { transcribeAudio } from '../modules/voice/transcribe.js';
import type { Store } from '../store.js';
import { body } from './body.js';
import { withClientDisconnect } from './disconnect.js';
import { json } from './response.js';
import type { RouteHandler } from './types.js';

const MAX_AUDIO_BODY_BYTES = 10_000_000;

export function createVoiceRoutes(store: Store): RouteHandler {
  return ({ req, res, method, parts }) => {
    if (
      method !== 'POST' ||
      parts.length !== 3 ||
      parts[0] !== 'api' ||
      parts[1] !== 'voice' ||
      parts[2] !== 'transcribe'
    ) {
      return false;
    }

    return withClientDisconnect(res, async (signal) => {
      const parsed = voiceTranscribeRequestSchema.parse(await body(req, MAX_AUDIO_BODY_BYTES));
      signal.throwIfAborted();
      const result = await transcribeAudio(store, parsed);
      signal.throwIfAborted();
      return json(res, result);
    });
  };
}
