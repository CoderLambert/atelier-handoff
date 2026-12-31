/**
 * @file 声明跨引擎驱动共享的事件流类型。
 * @implementation 由轮次和事件校验器推导，不引用原生 SDK 连接或响应。
 * @updated 2027-01-01T01:52:00+08:00
 */
import type { z } from 'zod';
import type { engineEventSchema, engineTurnSchema } from './events.js';
export type EngineEvent = z.infer<typeof engineEventSchema>;
export type EngineTurn = z.infer<typeof engineTurnSchema>;
