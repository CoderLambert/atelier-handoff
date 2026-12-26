/**
 * @file 定义网关配置更新与联网搜索连通性测试的跨端请求校验 Schema。
 * @implementation 集中沉淀原散落于服务端 HTTP 路由的网关配置与搜索测试 Zod 契约，作为前后端单源真相。
 * @updated 2026-12-26T04:17:00-08:00
 */
import { z } from 'zod';
import {
  providerEndpointIdSchema,
  providerEndpointSchema,
  voiceSttConfigSchema,
  webSearchConfigSchema,
} from './providers.js';
import { voiceTtsConfigSchema } from './voice-tts.js';

export const webSearchSecretsSchema = z.object({
  tavily: z.string().max(4096).nullable().optional(),
  brave: z.string().max(4096).nullable().optional(),
});

export type WebSearchSecrets = z.infer<typeof webSearchSecretsSchema>;

export const gatewayConfigUpdateSchema = z.object({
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
  webSearchSecrets: webSearchSecretsSchema.optional(),
  model: z.string().min(1).max(200).optional(),
  limitExecution: z.boolean().optional(),
  maxTurns: z.number().int().min(1).max(100).optional(),
  timeoutMs: z.number().int().min(10000).max(1800000).optional(),
});

export type GatewayConfigUpdateRequest = z.infer<typeof gatewayConfigUpdateSchema>;

export const webSearchTestRequestSchema = z
  .object({
    webSearch: webSearchConfigSchema.optional(),
    webSearchSecrets: webSearchSecretsSchema.optional(),
  })
  .optional();

export type WebSearchTestRequest = z.infer<typeof webSearchTestRequestSchema>;
