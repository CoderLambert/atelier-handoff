/**
 * @file 定义通道服务端客户端的连接接口与响应 Zod 校验模式。
 * @implementation 剥离 ChannelServerClient 的连接配置与通用 HTTP 响应 schema，保持客户端业务逻辑聚焦请求编排。
 * @updated 2026-12-03T23:26:00-06:00
 */
import { z } from 'zod';

export interface RuntimeConnectionInfo {
  origin: string;
  pairing: string;
}

export const bootstrapSummarySchema = z.object({
  csrfToken: z.string().min(1),
  projects: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string(),
        available: z.boolean(),
        path: z.string(),
      }),
    )
    .default([]),
  sessions: z
    .array(
      z.object({
        id: z.string().min(1),
        projectId: z.string().nullable(),
        title: z.string(),
        status: z.string(),
        updatedAt: z.string(),
      }),
    )
    .default([]),
  config: z
    .object({
      model: z.string().optional(),
    })
    .optional(),
});

export const responseErrorSchema = z.object({
  error: z.object({ code: z.string().optional(), message: z.string().optional() }),
});

export const sendMessageResponseSchema = z.object({
  run: z
    .object({
      id: z.string().min(1),
    })
    .optional(),
  queuedMessage: z
    .object({
      id: z.string().min(1),
    })
    .optional(),
});

export const messagesListResponseSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        runId: z.string(),
        role: z.enum(['user', 'assistant']),
        text: z.string(),
      }),
    )
    .default([]),
});
