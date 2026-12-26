/**
 * @file 提供网关配置、模型目录、语音测试与托管网关登录 HTTP 接口。
 * @implementation 复用 shared 单源 Zod 契约校验配置更新、联网搜索探活及语音 STT/TTS 与 Studio 预设接口，委托 GatewayService 执行业务操作。
 * @updated 2026-12-26T13:15:00Z
 */
import { AppError } from '#shared/errors.js';
import {
  gatewayConfigUpdateSchema,
  webSearchTestRequestSchema,
} from '#shared/providers/gateway-config.js';
import {
  voiceSttTestRequestSchema,
  voiceTtsDesignRequestSchema,
  voiceTtsDiscoverRequestSchema,
  voiceTtsPresetNameRequestSchema,
  voiceTtsPresetSaveRequestSchema,
  voiceTtsTestRequestSchema,
} from '#shared/voice.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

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
      const payload = voiceSttTestRequestSchema.parse(raw);
      return json(res, await gateway.testVoiceStt(payload));
    }
    if (url.pathname === '/api/config/voice-tts-test' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsTestRequestSchema.parse(raw);
      return json(res, await gateway.testVoiceTts(payload));
    }
    if (url.pathname === '/api/config/voice-tts-discover' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsDiscoverRequestSchema.parse(raw);
      return json(res, await gateway.discoverVoiceTts(payload));
    }
    if (url.pathname === '/api/config/voice-tts-design' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsDesignRequestSchema.parse(raw);
      return json(res, await gateway.designVoiceTtsStudio(payload));
    }
    if (url.pathname === '/api/config/voice-tts-preset-save' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req, 10_000_000);
      const payload = voiceTtsPresetSaveRequestSchema.parse(raw);
      return json(res, await gateway.saveVoiceTtsPresetStudio(payload));
    }
    if (url.pathname === '/api/config/voice-tts-preset-audio' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsPresetNameRequestSchema.parse(raw);
      return json(res, await gateway.getVoiceTtsPresetAudioStudio(payload));
    }
    if (url.pathname === '/api/config/voice-tts-preset-delete' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = voiceTtsPresetNameRequestSchema.parse(raw);
      return json(res, await gateway.deleteVoiceTtsPresetStudio(payload));
    }
    if (url.pathname === '/api/config/web-search-test' && method === 'POST') {
      if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      const raw = await body(req);
      const payload = webSearchTestRequestSchema.parse(raw);
      return json(res, await gateway.testWebSearch(payload));
    }
    if (parts[0] !== 'api' || parts[1] !== 'config') return false;
    if (method === 'PATCH') gateway.update(gatewayConfigUpdateSchema.parse(await body(req)));
    else if (method !== 'GET') throw new AppError('NOT_FOUND', '接口不存在。', 404);
    return json(res, await gateway.configInfo());
  };
}
