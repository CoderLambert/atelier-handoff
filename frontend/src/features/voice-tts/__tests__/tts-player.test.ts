/**
 * @file 覆盖前端语音播报播放器、预取队列、LRU 缓存淘汰、自动播放受限降级与自动播报守卫单元测试。
 * @implementation 使用注入的模拟音频元素、URL 管理器与合成函数，在无 DOM 环境中确定性验证全状态机。
 * @updated 2026-12-16T01:15:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { notifyLiveRunFinished, subscribeLiveRunFinished } from '../live-events';
import { createVoiceTtsPlayer } from '../tts-player';
import type { TtsAudioElementLike } from '../types';
import { findCompletedAssistantMessage, shouldTriggerAutoTts } from '../use-auto-tts';
import { parsePcmWavHeader } from '../web-audio-playback';

interface FakeAudio extends TtsAudioElementLike {
  playCalls: number;
  pauseCalls: number;
}

function makeFakeAudio(url: string, options: { failPlayOnceWith?: Error } = {}): FakeAudio {
  let failedOnce = false;
  const audio: FakeAudio = {
    src: url,
    playbackRate: 1,
    currentTime: 0,
    onended: null,
    onerror: null,
    playCalls: 0,
    pauseCalls: 0,
    async play() {
      audio.playCalls += 1;
      if (options.failPlayOnceWith && !failedOnce) {
        failedOnce = true;
        throw options.failPlayOnceWith;
      }
    },
    pause() {
      audio.pauseCalls += 1;
    },
  };
  return audio;
}

function makeUrlTracker() {
  let seq = 0;
  const created: string[] = [];
  const revoked: string[] = [];
  return {
    created,
    revoked,
    urlApi: {
      createObjectURL: () => {
        seq += 1;
        const url = `blob:mock-${seq}`;
        created.push(url);
        return url;
      },
      revokeObjectURL: (url: string) => {
        revoked.push(url);
      },
    },
  };
}

test('single-chunk playback hits LRU cache on replay without re-synthesizing', async () => {
  let synthesizeCalls = 0;
  const audios: FakeAudio[] = [];
  const urls = makeUrlTracker();
  const player = createVoiceTtsPlayer({
    synthesize: async () => {
      synthesizeCalls += 1;
      return { blob: new Blob(['audio']), contentType: 'audio/wav' };
    },
    createAudio: (url) => {
      const audio = makeFakeAudio(url);
      audios.push(audio);
      return audio;
    },
    urlApi: urls.urlApi,
  });

  await player.play({ messageId: 'm1', rawText: '你好，世界。' });
  assert.equal(player.getSnapshot().status, 'playing');
  assert.equal(synthesizeCalls, 1);

  audios[0]?.onended?.();
  assert.equal(player.getSnapshot().status, 'idle');

  await player.play({ messageId: 'm1', rawText: '你好，世界。' });
  assert.equal(synthesizeCalls, 1);
  assert.equal(player.getSnapshot().status, 'playing');
  assert.equal(player.getCacheSize(), 1);
});

test('multi-chunk playback prefetches next chunk and advances seamlessly', async () => {
  const requestedTexts: string[] = [];
  const audios: FakeAudio[] = [];
  const urls = makeUrlTracker();
  const player = createVoiceTtsPlayer({
    synthesize: async ({ input }) => {
      requestedTexts.push(input.text);
      return { blob: new Blob([input.text]), contentType: 'audio/wav' };
    },
    createAudio: (url) => {
      const audio = makeFakeAudio(url);
      audios.push(audio);
      return audio;
    },
    urlApi: urls.urlApi,
  });

  const longText = `${'这是第一段用于测试首段切分的自然语句。'.repeat(6)} ${'这是第二段用于验证异步预取队列和切段衔接的完整测试文本。'.repeat(6)}`;
  await player.play({ messageId: 'm-long', rawText: longText });

  // Chunk 0 is playing and chunk 1 should already be prefetched.
  assert.equal(player.getSnapshot().status, 'playing');
  assert.ok(player.getSnapshot().totalChunks >= 2);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(requestedTexts.length, 2);

  // Advance through remaining chunks to idle.
  let guard = 0;
  while (player.getSnapshot().status !== 'idle' && guard < 10) {
    guard += 1;
    const current = audios[audios.length - 1];
    current?.onended?.();
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(player.getSnapshot().status, 'idle');
  assert.equal(requestedTexts.length, player.getSnapshot().totalChunks === 0 ? audios.length : 0);
});

test('starting a new message preempts and aborts in-flight synthesis', async () => {
  let firstAborted = false;
  let resolveFirst: (() => void) | undefined;
  const urls = makeUrlTracker();
  let callIndex = 0;

  const player = createVoiceTtsPlayer({
    synthesize: async ({ signal }) => {
      callIndex += 1;
      if (callIndex === 1) {
        return await new Promise((resolve, reject) => {
          signal?.addEventListener('abort', () => {
            firstAborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
          resolveFirst = () => resolve({ blob: new Blob(['1']), contentType: 'audio/wav' });
        });
      }
      return { blob: new Blob(['2']), contentType: 'audio/wav' };
    },
    createAudio: (url) => makeFakeAudio(url),
    urlApi: urls.urlApi,
  });

  const firstPlay = player.play({ messageId: 'm-first', rawText: '第一条消息' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(player.getSnapshot().status, 'loading');
  assert.equal(player.getSnapshot().messageId, 'm-first');

  await player.play({ messageId: 'm-second', rawText: '第二条消息' });
  await firstPlay;
  resolveFirst?.();

  assert.equal(firstAborted, true);
  assert.equal(player.getSnapshot().status, 'playing');
  assert.equal(player.getSnapshot().messageId, 'm-second');
});

test('LRU cache evicts oldest entry and revokes its ObjectURL', async () => {
  const urls = makeUrlTracker();
  const player = createVoiceTtsPlayer({
    maxCacheEntries: 2,
    synthesize: async () => ({ blob: new Blob(['x']), contentType: 'audio/wav' }),
    createAudio: (url) => makeFakeAudio(url),
    urlApi: urls.urlApi,
  });

  await player.play({ messageId: 'm1', rawText: '第一句' });
  await player.play({ messageId: 'm2', rawText: '第二句' });
  assert.equal(player.getCacheSize(), 2);
  assert.deepEqual(urls.revoked, []);

  await player.play({ messageId: 'm3', rawText: '第三句' });
  assert.equal(player.getCacheSize(), 2);
  assert.deepEqual(urls.revoked, ['blob:mock-1']);

  player.clearCache();
  assert.equal(player.getCacheSize(), 0);
  assert.deepEqual(urls.revoked, ['blob:mock-1', 'blob:mock-2', 'blob:mock-3']);
});

test('NotAllowedError degrades silently to paused autoPlayBlocked and resumes cleanly', async () => {
  const urls = makeUrlTracker();
  const player = createVoiceTtsPlayer({
    synthesize: async () => ({ blob: new Blob(['x']), contentType: 'audio/wav' }),
    createAudio: (url) =>
      makeFakeAudio(url, {
        failPlayOnceWith: new DOMException('Autoplay blocked', 'NotAllowedError'),
      }),
    urlApi: urls.urlApi,
  });

  await player.play({ messageId: 'm-auto', rawText: '自动播报内容', isAutoPlay: true });
  assert.equal(player.getSnapshot().status, 'paused');
  assert.equal(player.getSnapshot().autoPlayBlocked, true);
  assert.equal(player.getSnapshot().error, null);

  await player.resume();
  assert.equal(player.getSnapshot().status, 'playing');
  assert.equal(player.getSnapshot().autoPlayBlocked, false);
});

test('shouldTriggerAutoTts enforces all safety and dedup guards', () => {
  const baseConfig = {
    engine: 'google-gemini' as const,
    gatewayMode: 'plan' as const,
    speed: 1.0,
    autoPlay: true,
    autoPlayMaxChars: 20,
    codeBlockMode: 'skip' as const,
    stripLinks: true,
  };
  const msg = { id: 'a1', role: 'assistant' as const, text: '你好世界' };

  assert.equal(
    shouldTriggerAutoTts({
      config: { ...baseConfig, autoPlay: false },
      muted: false,
      isSideChat: false,
      message: msg,
      playedMessageIds: new Set(),
    }).allow,
    false,
  );
  assert.equal(
    shouldTriggerAutoTts({
      config: baseConfig,
      muted: true,
      isSideChat: false,
      message: msg,
      playedMessageIds: new Set(),
    }).allow,
    false,
  );
  assert.equal(
    shouldTriggerAutoTts({
      config: baseConfig,
      muted: false,
      isSideChat: true,
      message: msg,
      playedMessageIds: new Set(),
    }).allow,
    false,
  );
  assert.equal(
    shouldTriggerAutoTts({
      config: baseConfig,
      muted: false,
      isSideChat: false,
      sessionOrigin: 'schedule',
      message: msg,
      playedMessageIds: new Set(),
    }).allow,
    false,
  );
  assert.equal(
    shouldTriggerAutoTts({
      config: baseConfig,
      muted: false,
      isSideChat: false,
      message: msg,
      playedMessageIds: new Set(['a1']),
    }).allow,
    false,
  );
  assert.equal(
    shouldTriggerAutoTts({
      config: baseConfig,
      muted: false,
      isSideChat: false,
      message: {
        id: 'a2',
        role: 'assistant',
        text: '这是一段远远超过二十个字上限的长文本内容用来触发跳过。',
      },
      playedMessageIds: new Set(),
    }).allow,
    false,
  );
  assert.equal(
    shouldTriggerAutoTts({
      config: baseConfig,
      muted: false,
      isSideChat: false,
      message: msg,
      playedMessageIds: new Set(),
    }).allow,
    true,
  );
});

test('live run.finished pub/sub delivers and unsubscribes cleanly', () => {
  const received: string[] = [];
  const unsubscribe = subscribeLiveRunFinished((event) => {
    received.push(`${event.sessionId}:${event.status ?? ''}`);
  });
  notifyLiveRunFinished({ sessionId: 's1', runId: 'r1', status: 'completed' });
  unsubscribe();
  notifyLiveRunFinished({ sessionId: 's2', runId: 'r2', status: 'completed' });
  assert.deepEqual(received, ['s1:completed']);
});

test('repeated setSpeed on Volcengine computes playbackRate relative to synthesized speed', async () => {
  const audios: FakeAudio[] = [];
  const urls = makeUrlTracker();
  const player = createVoiceTtsPlayer({
    synthesize: async () => ({ blob: new Blob(['mp3']), contentType: 'audio/mpeg' }),
    createAudio: (url) => {
      const audio = makeFakeAudio(url);
      audios.push(audio);
      return audio;
    },
    urlApi: urls.urlApi,
  });

  await player.play({
    messageId: 'm-volc',
    rawText: '测试火山倍速',
    config: {
      engine: 'volcengine-agent-plan',
      gatewayMode: 'plan',
      speed: 1.0,
      autoPlay: false,
      autoPlayMaxChars: 1500,
      codeBlockMode: 'skip',
      stripLinks: true,
    },
  });
  assert.equal(audios[0]?.playbackRate, 1.0);

  player.setSpeed(1.25);
  assert.equal(audios[0]?.playbackRate, 1.25);

  player.setSpeed(1.5);
  assert.equal(audios[0]?.playbackRate, 1.5);
});

test('changing speed mid-playback refetches the next chunk at the new server-side speed', async () => {
  const requests: Array<{ text: string; speed: number }> = [];
  const audios: FakeAudio[] = [];
  const urls = makeUrlTracker();
  const player = createVoiceTtsPlayer({
    synthesize: async ({ input }) => {
      requests.push({ text: input.text, speed: input.speed ?? 1 });
      return { blob: new Blob([input.text]), contentType: 'audio/wav' };
    },
    createAudio: (url) => {
      const audio = makeFakeAudio(url);
      audios.push(audio);
      return audio;
    },
    urlApi: urls.urlApi,
  });
  const longText = `${'这是第一段用于测试首段切分的自然语句。'.repeat(6)} ${'这是第二段用于验证变速后预取失效与重新合成的完整测试文本。'.repeat(6)}`;
  await player.play({
    messageId: 'm-speed-refetch',
    rawText: longText,
    config: {
      engine: 'openai-compatible',
      gatewayMode: 'plan',
      speed: 1.0,
      autoPlay: false,
      autoPlayMaxChars: 1500,
      codeBlockMode: 'skip',
      stripLinks: true,
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  const nextChunkText = requests[1]?.text;
  assert.ok(nextChunkText, 'expected a prefetched second chunk');
  assert.equal(requests[1]?.speed, 1);

  player.setSpeed(1.5);
  audios[0]?.onended?.();
  await new Promise((resolve) => setTimeout(resolve, 10));

  const refreshed = requests.filter(
    (request) => request.text === nextChunkText && request.speed === 1.5,
  );
  assert.equal(refreshed.length, 1, 'second chunk must be synthesized at the new speed');
  assert.equal(player.getSnapshot().currentChunkIndex, 1);
  assert.equal(audios[audios.length - 1]?.playbackRate, 1);
});

test('findCompletedAssistantMessage does not fall back to stale message when runId is not yet in snapshot', () => {
  const olderMessage = {
    id: 'msg-old',
    sessionId: 's1',
    runId: 'run-1',
    role: 'assistant' as const,
    text: '上一轮回答',
    createdAt: '2026-12-15T00:00:00Z',
  };
  const newMessage = {
    id: 'msg-new',
    sessionId: 's1',
    runId: 'run-2',
    role: 'assistant' as const,
    text: '本轮新回答',
    createdAt: '2026-12-15T00:01:00Z',
  };

  assert.equal(findCompletedAssistantMessage([olderMessage], 'run-2'), undefined);
  assert.equal(findCompletedAssistantMessage([olderMessage, newMessage], 'run-2')?.id, 'msg-new');
});

test('NotSupportedError on HTMLAudioElement falls back to Web Audio playback without re-fetching', async () => {
  const urls = makeUrlTracker();
  let synthCalls = 0;
  let webAudioCalls = 0;

  const player = createVoiceTtsPlayer({
    urlApi: urls.urlApi,
    synthesize: async () => {
      synthCalls += 1;
      return { blob: new Blob(['RIFF....WAVE']), contentType: 'audio/wav' };
    },
    createAudio: (url) => {
      const err = new Error('Failed to load because no supported source was found.');
      err.name = 'NotSupportedError';
      return makeFakeAudio(url, { failPlayOnceWith: err });
    },
    createWebAudio: async () => {
      webAudioCalls += 1;
      return makeFakeAudio('webaudio://tts-buffer');
    },
  });

  await player.play({
    messageId: 'm-webaudio-fallback',
    rawText: '测试 Web Audio 直接回退。',
    config: {
      engine: 'google-gemini',
      gatewayMode: 'plan',
      speed: 1.0,
      autoPlay: false,
      autoPlayMaxChars: 1500,
      codeBlockMode: 'skip',
      stripLinks: true,
    },
  });

  assert.equal(synthCalls, 1);
  assert.equal(webAudioCalls, 1);
  assert.equal(player.getSnapshot().status, 'playing');
  assert.equal(player.getSnapshot().error, null);
});

test('NotSupportedError on Volcengine mp3 retries with wav and succeeds via Web Audio', async () => {
  const urls = makeUrlTracker();
  const seenFormats: Array<string | undefined> = [];

  const player = createVoiceTtsPlayer({
    urlApi: urls.urlApi,
    synthesize: async ({ input }) => {
      seenFormats.push(input.format);
      if (input.format === 'wav') {
        return {
          blob: new Blob(['RIFF....WAVE'], { type: 'audio/wav' }),
          contentType: 'audio/wav',
        };
      }
      return { blob: new Blob(['mp3'], { type: 'audio/mpeg' }), contentType: 'audio/mpeg' };
    },
    createAudio: (url) => {
      const err = new Error('Failed to load because no supported source was found.');
      err.name = 'NotSupportedError';
      return makeFakeAudio(url, { failPlayOnceWith: err });
    },
    createWebAudio: async (blob) => {
      if (blob.type !== 'audio/wav') {
        throw new Error('Unable to decode MP3');
      }
      return makeFakeAudio('webaudio://tts-wav');
    },
  });

  await player.play({
    messageId: 'm-wav-fallback',
    rawText: '测试自动回退 WAV 播放。',
    config: {
      engine: 'volcengine-agent-plan',
      gatewayMode: 'plan',
      speed: 1.0,
      autoPlay: false,
      autoPlayMaxChars: 1500,
      codeBlockMode: 'skip',
      stripLinks: true,
    },
  });

  assert.deepEqual(seenFormats, [undefined, 'wav']);
  assert.equal(player.getSnapshot().status, 'playing');
  assert.equal(player.getSnapshot().error, null);
  assert.equal(urls.revoked.length, 1);
});

test('parsePcmWavHeader parses standard 44-byte RIFF/WAVE PCM16 header', () => {
  const buf = new ArrayBuffer(48);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 40, true);
  bytes.set([0x57, 0x41, 0x56, 0x45], 8);
  bytes.set([0x66, 0x6d, 0x74, 0x20], 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  bytes.set([0x64, 0x61, 0x74, 0x61], 36);
  view.setUint32(40, 4, true);

  const parsed = parsePcmWavHeader(buf);
  assert.deepEqual(parsed, {
    channels: 1,
    sampleRate: 24000,
    bitsPerSample: 16,
    audioFormat: 1,
    dataOffset: 44,
    dataLength: 4,
  });
});

test('synthesis error sets structured errorCode and retry() replays the failed message cleanly', async () => {
  const urls = makeUrlTracker();
  let attempt = 0;

  const player = createVoiceTtsPlayer({
    urlApi: urls.urlApi,
    synthesize: async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new TypeError('Failed to fetch');
      }
      return { blob: new Blob(['ok'], { type: 'audio/wav' }), contentType: 'audio/wav' };
    },
    createAudio: (url) => makeFakeAudio(url),
  });

  await player.play({ messageId: 'm-retry', rawText: '断网后需要重试的回复内容。' });
  assert.equal(player.getSnapshot().status, 'error');
  assert.equal(player.getSnapshot().errorCode, 'network');
  assert.equal(player.getSnapshot().canRetry, true);

  await player.retry();
  assert.equal(player.getSnapshot().status, 'playing');
  assert.equal(player.getSnapshot().error, null);
  assert.equal(player.getSnapshot().errorCode, null);

  player.stop();
  assert.equal(player.getSnapshot().status, 'idle');
  assert.equal(player.getSnapshot().canRetry, false);
});

test('audio element onerror classifies as unsupported_audio without leaking raw error code loss', async () => {
  const urls = makeUrlTracker();
  const audios: FakeAudio[] = [];

  const player = createVoiceTtsPlayer({
    urlApi: urls.urlApi,
    synthesize: async () => ({
      blob: new Blob(['bad'], { type: 'audio/mpeg' }),
      contentType: 'audio/mpeg',
    }),
    createAudio: (url) => {
      const audio = makeFakeAudio(url);
      audios.push(audio);
      return audio;
    },
  });

  await player.play({ messageId: 'm-audio-err', rawText: '音频元素报错测试。' });
  assert.equal(player.getSnapshot().status, 'playing');

  audios[0]?.onerror?.();
  assert.equal(player.getSnapshot().status, 'error');
  assert.equal(player.getSnapshot().errorCode, 'unsupported_audio');
  assert.match(player.getSnapshot().error ?? '', /Audio playback error/u);
});
