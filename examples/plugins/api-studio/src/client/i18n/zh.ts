/**
 * @file API Studio 中文（zh）文案词典入口。
 * @implementation 聚合 zh/ 下各领域分片，保持与另一语言词典键集合完全对齐。
 * @updated 2026-12-29T23:26:00-08:00
 */
import { ZH_CORE_MESSAGES } from './zh/core.js';
import { ZH_REALTIME_RUNNER_MESSAGES } from './zh/realtime-runner.js';
import { ZH_SCHEMA_DESIGN_MESSAGES } from './zh/schema-design.js';

export const ZH_MESSAGES = {
  ...ZH_CORE_MESSAGES,
  ...ZH_REALTIME_RUNNER_MESSAGES,
  ...ZH_SCHEMA_DESIGN_MESSAGES,
} as const;
