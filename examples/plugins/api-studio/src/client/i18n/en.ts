/**
 * @file API Studio 英文（en）文案词典入口。
 * @implementation 聚合 en/ 下各领域分片，保持与另一语言词典键集合完全对齐。
 * @updated 2026-12-29T23:26:00-08:00
 */
import { EN_CORE_MESSAGES } from './en/core.js';
import { EN_REALTIME_RUNNER_MESSAGES } from './en/realtime-runner.js';
import { EN_SCHEMA_DESIGN_MESSAGES } from './en/schema-design.js';

export const EN_MESSAGES = {
  ...EN_CORE_MESSAGES,
  ...EN_REALTIME_RUNNER_MESSAGES,
  ...EN_SCHEMA_DESIGN_MESSAGES,
} as const;
