/**
 * @file 将语音播报播放器产生的原始错误归类为稳定的前端错误码及可恢复元数据。
 * @implementation 统一识别 ApiError 状态码/业务码、浏览器媒体异常与常见网络/配置错误文案，避免技术细节直接暴露给主界面。
 * @updated 2026-12-16T00:35:00+08:00
 */

export type TtsErrorCode =
  | 'network'
  | 'timeout'
  | 'config_missing'
  | 'unauthorized'
  | 'rate_limited'
  | 'unsupported_audio'
  | 'empty_audio'
  | 'service_error'
  | 'unknown';

export interface TtsErrorDescriptor {
  code: TtsErrorCode;
  retryable: boolean;
  configRelated: boolean;
}

export const TTS_ERROR_DESCRIPTORS: Readonly<Record<TtsErrorCode, TtsErrorDescriptor>> = {
  network: { code: 'network', retryable: true, configRelated: false },
  timeout: { code: 'timeout', retryable: true, configRelated: false },
  config_missing: { code: 'config_missing', retryable: false, configRelated: true },
  unauthorized: { code: 'unauthorized', retryable: false, configRelated: true },
  rate_limited: { code: 'rate_limited', retryable: true, configRelated: false },
  unsupported_audio: { code: 'unsupported_audio', retryable: true, configRelated: false },
  empty_audio: { code: 'empty_audio', retryable: true, configRelated: false },
  service_error: { code: 'service_error', retryable: true, configRelated: false },
  unknown: { code: 'unknown', retryable: true, configRelated: false },
};

export const TTS_ERROR_MESSAGE_KEY = {
  network: 'voiceTts.errorNetwork',
  timeout: 'voiceTts.errorTimeout',
  config_missing: 'voiceTts.errorConfigMissing',
  unauthorized: 'voiceTts.errorUnauthorized',
  rate_limited: 'voiceTts.errorRateLimited',
  unsupported_audio: 'voiceTts.errorUnsupportedAudio',
  empty_audio: 'voiceTts.errorEmptyAudio',
  service_error: 'voiceTts.errorService',
  unknown: 'voiceTts.errorUnknown',
} as const satisfies Record<TtsErrorCode, string>;

interface ErrorShape {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  status?: unknown;
}

function isErrorShape(value: unknown): value is ErrorShape {
  return typeof value === 'object' && value !== null;
}

function classifyByMessage(message: string): TtsErrorCode | null {
  const normalized = message.trim();
  if (!normalized) return null;

  if (/\btimeout\b|timed?\s*out|超时|\b504\b|\b408\b/iu.test(normalized)) {
    return 'timeout';
  }
  if (
    /failed to fetch|network\s*error|err_network|econnrefused|econnreset|enotfound|eai_again|fetch failed|offline|load failed|网络|连接失败|无法连接/iu.test(
      normalized,
    )
  ) {
    return 'network';
  }
  if (
    /tts_unavailable|未检测到可用|未配置|缺少.*密钥|api\s*key.*(?:missing|required|not\s+configured)|不存在或已停用|与当前语音播报引擎.*不兼容|请.*设置.*语音/iu.test(
      normalized,
    )
  ) {
    return 'config_missing';
  }
  if (
    /\b401\b|\b403\b|unauthorized|forbidden|invalid.*api[\s_-]*key|authentication|鉴权|认证失败|密钥无效|无权/iu.test(
      normalized,
    )
  ) {
    return 'unauthorized';
  }
  if (/\b429\b|rate\s*limit|too\s+many\s+requests|quota|限流|配额|频率过高/iu.test(normalized)) {
    return 'rate_limited';
  }
  if (
    /audio playback error|not\s*supported|no supported source|unable to decode|decodeaudiodata|invalid audio|无效音频|非音频数据|audiocontext|web audio|tts_invalid_audio/iu.test(
      normalized,
    )
  ) {
    return 'unsupported_audio';
  }
  if (/tts_empty|未返回.*音频|空音频|empty audio/iu.test(normalized)) {
    return 'empty_audio';
  }
  if (
    /\b5\d\d\b|http\s*5\d\d|tts_failed|bad gateway|service unavailable|internal server error|响应格式无效|响应帧结构无效|无法解析/iu.test(
      normalized,
    )
  ) {
    return 'service_error';
  }
  return null;
}

export function getTtsErrorDescriptor(code: TtsErrorCode): TtsErrorDescriptor {
  return TTS_ERROR_DESCRIPTORS[code];
}

export function classifyTtsError(
  error: unknown,
  fallbackCode?: TtsErrorCode | null,
): TtsErrorDescriptor {
  if (typeof error === 'string') {
    const matched = classifyByMessage(error);
    if (matched) return TTS_ERROR_DESCRIPTORS[matched];
    return fallbackCode ? TTS_ERROR_DESCRIPTORS[fallbackCode] : TTS_ERROR_DESCRIPTORS.unknown;
  }

  if (isErrorShape(error)) {
    const code = typeof error.code === 'string' ? error.code : undefined;
    const status = typeof error.status === 'number' ? error.status : undefined;
    const name = typeof error.name === 'string' ? error.name : undefined;
    const message = typeof error.message === 'string' ? error.message : '';

    if (code === 'TTS_UNAVAILABLE') return TTS_ERROR_DESCRIPTORS.config_missing;
    if (code === 'TTS_INVALID_AUDIO') return TTS_ERROR_DESCRIPTORS.unsupported_audio;
    if (code === 'TTS_EMPTY') return TTS_ERROR_DESCRIPTORS.empty_audio;

    if (status === 401 || status === 403) return TTS_ERROR_DESCRIPTORS.unauthorized;
    if (status === 429) return TTS_ERROR_DESCRIPTORS.rate_limited;
    if (status === 408 || status === 504) return TTS_ERROR_DESCRIPTORS.timeout;

    if (name === 'TimeoutError') return TTS_ERROR_DESCRIPTORS.timeout;
    if (name === 'NotSupportedError') return TTS_ERROR_DESCRIPTORS.unsupported_audio;

    const matchedMessage = classifyByMessage(message);
    if (matchedMessage) return TTS_ERROR_DESCRIPTORS[matchedMessage];

    if (status !== undefined && status >= 500) return TTS_ERROR_DESCRIPTORS.service_error;
  }

  return fallbackCode ? TTS_ERROR_DESCRIPTORS[fallbackCode] : TTS_ERROR_DESCRIPTORS.unknown;
}
