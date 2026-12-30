/**
 * @file 覆盖语音播报错误归类纯函数的所有稳定错误码、可重试标记与配置相关性判定。
 * @implementation 验证原始字符串、ApiError 风格状态码/业务码、DOMException 及未知错误兜底的确定性映射。
 * @updated 2026-12-16T00:45:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyTtsError, getTtsErrorDescriptor } from '../tts-error';

test('classifyTtsError maps technical audio playback strings to unsupported_audio', () => {
  assert.deepEqual(classifyTtsError('Audio playback error (audio/mpeg, 123B)'), {
    code: 'unsupported_audio',
    retryable: true,
    configRelated: false,
  });
  assert.deepEqual(
    classifyTtsError(
      'Failed to load because no supported source was found. [audio/mpeg, 123B, magic:494433]',
    ),
    {
      code: 'unsupported_audio',
      retryable: true,
      configRelated: false,
    },
  );
  assert.deepEqual(classifyTtsError({ code: 'TTS_INVALID_AUDIO', status: 200, message: 'bad' }), {
    code: 'unsupported_audio',
    retryable: true,
    configRelated: false,
  });
});

test('classifyTtsError maps configuration and credential errors with configRelated=true', () => {
  assert.deepEqual(
    classifyTtsError({
      code: 'TTS_UNAVAILABLE',
      status: 400,
      message: '未检测到可用的 Google Gemini 语音播报密钥，请在「设置 → 语音」关联提供商。',
    }),
    {
      code: 'config_missing',
      retryable: false,
      configRelated: true,
    },
  );
  assert.deepEqual(
    classifyTtsError(
      '语音播报绑定的模型提供方「google」不存在或已停用，请在「设置 → 语音」中重新选择。',
    ),
    {
      code: 'config_missing',
      retryable: false,
      configRelated: true,
    },
  );
  assert.deepEqual(classifyTtsError({ status: 401, message: 'Unauthorized' }), {
    code: 'unauthorized',
    retryable: false,
    configRelated: true,
  });
  assert.deepEqual(classifyTtsError('HTTP 403 Forbidden: invalid api key'), {
    code: 'unauthorized',
    retryable: false,
    configRelated: true,
  });
});

test('classifyTtsError maps network, timeout, rate limit, empty audio, and server failures', () => {
  assert.deepEqual(classifyTtsError(new TypeError('Failed to fetch')), {
    code: 'network',
    retryable: true,
    configRelated: false,
  });
  assert.deepEqual(classifyTtsError(new DOMException('The operation timed out', 'TimeoutError')), {
    code: 'timeout',
    retryable: true,
    configRelated: false,
  });
  assert.deepEqual(classifyTtsError({ status: 429, message: 'Too Many Requests' }), {
    code: 'rate_limited',
    retryable: true,
    configRelated: false,
  });
  assert.deepEqual(
    classifyTtsError({ code: 'TTS_EMPTY', status: 502, message: '未返回音频数据' }),
    {
      code: 'empty_audio',
      retryable: true,
      configRelated: false,
    },
  );
  assert.deepEqual(classifyTtsError({ status: 502, message: 'Bad Gateway' }), {
    code: 'service_error',
    retryable: true,
    configRelated: false,
  });
});

test('classifyTtsError falls back to fallbackCode or unknown for unrecognized errors', () => {
  assert.deepEqual(classifyTtsError('Some unexpected failure'), {
    code: 'unknown',
    retryable: true,
    configRelated: false,
  });
  assert.deepEqual(classifyTtsError(null, 'network'), getTtsErrorDescriptor('network'));
});
