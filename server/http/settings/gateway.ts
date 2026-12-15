/**
 * @file 提供网关配置、模型目录、语音测试与托管网关登录 HTTP 接口。
 * @implementation 用精确路径处理模型、登录及语音 STT/TTS 连通性测试请求，保留 config 前缀的读写契约并校验多 ProviderEndpoint、联网搜索、语音播报与独立密钥更新。
 * @updated 2026-12-15T23:25:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  providerEndpointIdSchema,
  providerEndpointSchema,
  voiceSttConfigSchema,
  voiceTtsConfigSchema,
  webSearchConfigSchema,
} from '#shared/types.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const configSchema = z.object({
  gateway: z.string().url().optional(),
  managedGateway: z.boolean().optional(),
  shuntEnabled: z.boolean().optional(),
  magpieEnabled: z.boolean().optional(),
  providers: z.array(providerEndpointSchema).max(32).optional(),
  providerSecrets: z.record(providerEndpointIdSchema, z.string().max(4096).nullable()).optional(),
  webSearch: webSearchConfigSchema.optional(),
  voiceStt: voiceSttConfigSchema.optional(),
  voiceSttSecret: z.string().max(4096).nullable().optional(),
  voiceTts: voiceTtsConfigSchema.optional(),
  voiceTtsSecret: z.string().max(4096).nullable().optional(),
  webSearchSecrets: z
    .object({
      tavily: z.string().max(4096).nullable().optional(),
      brave: z.string().max(4096).nullable().optional(),
    })
    .optional(),
  model: z.string().min(1).max(200).optional(),
  limitExecution: z.boolean().optional(),
  maxTurns: z.number().int().min(1).max(100).optional(),
  timeoutMs: z.number().int().min(10000).max(1800000).optional(),
});

const webSearchTestSchema = z
  .object({
    webSearch: webSearchConfigSchema.optional(),
    webSearchSecrets: z
      .object({
        tavily: z.string().max(4096).nullable().optional(),
        brave: z.string().max(4096).nullable().optional(),
      })
      .optional(),
  })
  .optional();

const voiceSttTestSchema = z
  .object({
    voiceStt: voiceSttConfigSchema.optional(),
    voiceSttSecret: z.string().max(4096).nullable().optional(),
  })
  .optional();

const voiceTtsTestSchema = z
  .object({
    voiceTts: voiceTtsConfigSchema.optional(),
    voiceTtsSecret: z.string().max(4096).nullable().optional(),
    sampleText: z.string().trim().min(1).max(200).optional(),
    locale: z.string().trim().min(1).max(32).optional(),
  })
  .optional();

const voiceTtsDiscoverSchema = z
  .object({
    voiceTts: voiceTtsConfigSchema.optional(),
    voiceTtsSecret: z.string().max(4096).nullable().optional(),
  })
  .optional();

const voiceTtsDesignSchema = z.object({
  voiceTts: voiceTtsConfigSchema.optional(),
  voiceTtsSecret: z.string().max(4096).nullable().optional(),
  text: z.string().trim().min(1).max(2000),
  instructions: z.string().trim().min(1).max(500),
  language: z.string().trim().min(1).max(32).optional(),
  seed: z.number().int().optional(),
  saveAsPreset: z.string().trim().min(1).max(120).optional(),
  emoMode: z.number().int().min(0).max(3).optional(),
  emoText: z.string().trim().max(300).optional(),
});

const voiceTtsPresetSaveSchema = z.object({
  voiceTts: voiceTtsConfigSchema.optional(),
  voiceTtsSecret: z.string().max(4096).nullable().optional(),
  name: z.string().trim().min(1).max(120),
  audioBase64: z.string().min(16).max(10_000_000),
  emoMode: z.number().int().min(0).max(3).optional(),
  emoText: z.string().trim().max(300).optional(),
  emoWeight: z.number().min(0).max(1).optional(),
});

const voiceTtsPresetNameSchema = z.object({
  voiceTts: voiceTtsConfigSchema.optional(),
  voiceTtsSecret: z.string().max(4096).nullable().optional(),
  name: z.string().trim().min(1).max(120),
});

export interface GatewayRouteOptions {
  gateway: Pick<
    GatewayService,
    | 'configInfo'
    | 'update'
    | 'testWebSearch'
    | 'testVoiceStt'
    | 'testVoiceTts'
    | 'discoverVoiceTts'
    | 'designVoiceTtsStudio'
    | 'saveVoiceTtsPresetStudio'
    | 'getVoiceTtsPresetAudioStudio'
    | 'deleteVoiceTtsPresetStudio'
    | 'models'
    | 'login'
  >;
  isShuttingDown(): boolean;
}

export function createGatewayRoutes({
  gateway,
  isShuttingDown,
}: GatewayRouteOptions): RouteHandler {
  return async ({ req, res, url, parts, method }) => {
    if (url.pathname === '/api/models' && method === 'GET')
      return json(res, await gateway.models(url.searchParams.get('refresh') === '1'));
    if (url.pathname === '/api/config/gateway-login' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      await gateway.login();
      return json(res, await gateway.configInfo());
    }
    if (url.pathname === '/api/config/voice-stt-test' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceSttTestSchema.parse(raw);
      return json(res, await gateway.testVoiceStt(payload));
    }
    if (url.pathname === '/api/config/voice-tts-test' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsTestSchema.parse(raw);
      return json(res, await gateway.testVoiceTts(payload));
    }
    if (url.pathname === '/api/config/voice-tts-discover' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsDiscoverSchema.parse(raw);
      return json(res, await gateway.discoverVoiceTts(payload));
    }
    if (url.pathname === '/api/config/voice-tts-design' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsDesignSchema.parse(raw);
      return json(res, await gateway.designVoiceTtsStudio(payload));
    }
    if (url.pathname === '/api/config/voice-tts-preset-save' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req, 10_000_000);
      const payload = voiceTtsPresetSaveSchema.parse(raw);
      return json(res, await gateway.saveVoiceTtsPresetStudio(payload));
    }
    if (url.pathname === '/api/config/voice-tts-preset-audio' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsPresetNameSchema.parse(raw);
      return json(res, await gateway.getVoiceTtsPresetAudioStudio(payload));
    }
    if (url.pathname === '/api/config/voice-tts-preset-delete' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsPresetNameSchema.parse(raw);
      return json(res, await gateway.deleteVoiceTtsPresetStudio(payload));
    }
    if (url.pathname === '/api/config/web-search-test' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = webSearchTestSchema.parse(raw);
      return json(res, await gateway.testWebSearch(payload));
    }
    if (parts[0] !== 'api' || parts[1] !== 'config') return false;
    if (method === 'PATCH') gateway.update(configSchema.parse(await body(req)));
    else if (method !== 'GET') throw new AppError('NOT_FOUND', '接口不存在。', 404);
    return json(res, await gateway.configInfo());
  };
}
