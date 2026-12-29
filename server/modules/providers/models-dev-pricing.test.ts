/**
 * @file 验证 models.dev 目录投影、反序列化与查询对模型单价字段的保留。
 * @implementation 覆盖基础单价、cache_read/cache_write、context_over_200k 阶梯定价及旧版本缓存失效。
 * @updated 2026-12-29T00:58:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MODELS_DEV_INDEX_VERSION,
  lookupModelsDevIndex,
  parseStoredModelsDevIndex,
  projectModelsDevApiPayload,
} from './models-dev-index.js';
import { isChatCapableModelId } from './discovery.js';

test('projectModelsDevApiPayload and parseStoredModelsDevIndex preserve model pricing fields', () => {
  const payload = {
    google: {
      api: 'https://generativelanguage.googleapis.com/v1beta',
      models: {
        'gemini-2.5-pro': {
          id: 'gemini-2.5-pro',
          limit: { context: 1_048_576, output: 65_536 },
          cost: {
            input: 1.25,
            output: 10,
            cache_read: 0.31,
            context_over_200k: {
              input: 2.5,
              output: 15,
              cache_read: 0.625,
            },
          },
        },
      },
    },
  };

  const projected = projectModelsDevApiPayload(payload, 1_700_000_000_000, 'etag-1');
  assert.ok(projected);
  assert.ok(MODELS_DEV_INDEX_VERSION >= 2);

  const roundTripped = parseStoredModelsDevIndex(JSON.parse(JSON.stringify(projected)));
  assert.ok(roundTripped);

  const caps = lookupModelsDevIndex(roundTripped, {
    modelId: 'gemini-2.5-pro',
    providerId: 'google',
  });
  assert.deepEqual(caps?.pricing, {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10,
    cacheReadPerMillionUsd: 0.31,
    contextOver200k: {
      inputPerMillionUsd: 2.5,
      outputPerMillionUsd: 15,
      cacheReadPerMillionUsd: 0.625,
    },
  });
});

test('parseStoredModelsDevIndex invalidates v1 caches that lack pricing fields', () => {
  assert.equal(
    parseStoredModelsDevIndex({
      version: 1,
      fetchedAt: 1_700_000_000_000,
      providers: {
        google: { models: { 'gemini-2.5-pro': { contextWindow: 1_000_000 } } },
      },
    }),
    undefined,
  );
});

test('parseStoredModelsDevIndex drops invalid or negative pricing fields safely', () => {
  const parsed = parseStoredModelsDevIndex({
    version: MODELS_DEV_INDEX_VERSION,
    fetchedAt: 1_700_000_000_000,
    providers: {
      google: {
        models: {
          'gemini-2.5-pro': {
            contextWindow: 1_000_000,
            pricing: { inputPerMillionUsd: -1, outputPerMillionUsd: 10 },
          },
        },
      },
    },
  });
  assert.ok(parsed);
  const caps = lookupModelsDevIndex(parsed, {
    modelId: 'gemini-2.5-pro',
    providerId: 'google',
  });
  assert.equal(caps?.pricing, undefined);
});

test('lookupModelsDevIndex falls back to openrouter vendor/model alias when primary provider misses exact ID', () => {
  const payload = {
    google: {
      api: 'https://generativelanguage.googleapis.com/v1beta',
      models: {
        'gemini-helium': {
          id: 'gemini-helium',
          limit: { context: 1_048_576, output: 65_536 },
          cost: { input: 1.5, output: 7.5 },
        },
      },
    },
    openrouter: {
      api: 'https://openrouter.ai/api/v1',
      models: {
        'google/gemini-4-helium': {
          id: 'google/gemini-4-helium',
          limit: { context: 1_048_576, output: 65_536 },
          cost: { input: 1.5, output: 7.5, cache_read: 0.375 },
        },
      },
    },
  };
  const projected = projectModelsDevApiPayload(payload, 1_700_000_000_000);
  assert.ok(projected);
  const caps = lookupModelsDevIndex(projected, {
    modelId: 'gemini-4-helium',
    providerId: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    protocol: 'google-gemini',
  });
  assert.deepEqual(caps?.pricing, {
    inputPerMillionUsd: 1.5,
    outputPerMillionUsd: 7.5,
    cacheReadPerMillionUsd: 0.375,
  });
});

test('lookupModelsDevIndex resolves versioned Gemini codename aliases (gemini-4-helium -> gemini-helium) in same provider', () => {
  const payload = {
    google: {
      api: 'https://generativelanguage.googleapis.com/v1beta',
      models: {
        'gemini-helium': {
          id: 'gemini-helium',
          limit: { context: 1_048_576, output: 65_536 },
          reasoning: true,
          modalities: { input: ['text', 'image', 'pdf', 'audio', 'video'] },
          cost: { input: 1.5, output: 7.5, cache_read: 0.075 },
        },
      },
    },
    openrouter: {
      api: 'https://openrouter.ai/api/v1',
      models: {
        'google/gemini-helium': {
          id: 'google/gemini-helium',
          limit: { context: 1_048_576, output: 65_536 },
          cost: { input: 1.5, output: 7.5, cache_read: 0.075 },
        },
      },
    },
  };
  const projected = projectModelsDevApiPayload(payload, 1_700_000_000_000);
  assert.ok(projected);
  const caps = lookupModelsDevIndex(projected, {
    modelId: 'gemini-4-helium',
    providerId: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    protocol: 'google-gemini',
  });
  assert.deepEqual(caps?.pricing, {
    inputPerMillionUsd: 1.5,
    outputPerMillionUsd: 7.5,
    cacheReadPerMillionUsd: 0.075,
  });
  assert.equal(caps?.imageInput, true);
  assert.deepEqual(caps?.inputModalities, {
    image: true,
    pdf: true,
    audio: true,
    video: true,
  });
});

test('lookupModelsDevIndex strips dated/preview suffixes when matching canonical provider model', () => {
  const payload = {
    anthropic: {
      api: 'https://api.anthropic.com/v1',
      models: {
        'claude-sonnet-4-5': {
          id: 'claude-sonnet-4-5',
          limit: { context: 200_000, output: 16_384 },
          cost: { input: 3, output: 15, cache_read: 0.3 },
        },
      },
    },
  };
  const projected = projectModelsDevApiPayload(payload, 1_700_000_000_000);
  assert.ok(projected);
  const caps = lookupModelsDevIndex(projected, {
    modelId: 'claude-sonnet-4-5-20250929',
    providerId: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
  });
  assert.deepEqual(caps?.pricing, {
    inputPerMillionUsd: 3,
    outputPerMillionUsd: 15,
    cacheReadPerMillionUsd: 0.3,
  });
});

test('lookupModelsDevIndex does not collapse generic versioned Gemini tiers (gemini-2.5-pro -> gemini-pro)', () => {
  const payload = {
    google: {
      api: 'https://generativelanguage.googleapis.com/v1beta',
      models: {
        'gemini-pro': {
          id: 'gemini-pro',
          limit: { context: 32_768, output: 8_192 },
          cost: { input: 0.5, output: 1.5 },
        },
      },
    },
  };
  const projected = projectModelsDevApiPayload(payload, 1_700_000_000_000);
  assert.ok(projected);
  const caps = lookupModelsDevIndex(projected, {
    modelId: 'gemini-2.5-pro',
    providerId: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    protocol: 'google-gemini',
  });
  assert.equal(caps, undefined);
});

test('isChatCapableModelId excludes non-LLM models like nano-banana, transcribe, imagen, tts, whisper, embedding', () => {
  for (const nonChat of [
    'gemini-nano-banana-2.1',
    'gemini-nano-banana-3',
    'gemini-transcribe-1',
    'imagen-3.0-generate-002',
    'veo-2.0-generate-001',
    'tts-1-hd',
    'whisper-1',
    'dall-e-3',
    'gpt-image-1',
    'text-embedding-3-large',
    'omni-moderation-latest',
  ]) {
    assert.equal(isChatCapableModelId(nonChat), false, `expected ${nonChat} to be excluded`);
  }
  for (const chat of [
    'gemini-4-helium',
    'gemini-3.5-flash',
    'gemini-3.1-flash-lite',
    'deepseek-reasoner',
    'claude-opus-4-6',
    'gpt-4o',
    'qwen3-coder-32b',
  ]) {
    assert.equal(isChatCapableModelId(chat), true, `expected ${chat} to be kept`);
  }
});
