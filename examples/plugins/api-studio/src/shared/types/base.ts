/**
 * @file 定义 API Studio 共享基础常量、HTTP 方法、参数类型与键值行结构。
 * @implementation 包含插件 ID、存储键、容量与超时上限常量，以及 `KeyValueRow` 等基础契约类型。
 * @updated 2026-12-29T23:25:00-08:00
 */

export const PLUGIN_ID = 'community.api-studio' as const;
export const STORAGE_STATE_KEY = 'api-studio:state:v1' as const;
export const STORAGE_HISTORY_KEY = 'api-studio:history:v1' as const;
export const MAX_HISTORY_ENTRIES = 50;
export const MAX_RESPONSE_BYTES = 512 * 1024;
export const MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_BINARY_RESPONSE_BYTES = 2 * 1024 * 1024;
export const MAX_WS_MESSAGES = 200;
export const MAX_WS_FRAME_CHARS = 65_536;
export const MAX_SSE_EVENTS = 500;
export const MAX_SSE_EVENT_CHARS = 131_072;
export const MAX_SSE_AGGREGATED_CHARS = 200_000;
export const DEFAULT_HTTP_TIMEOUT_MS = 8_500;
export const MAX_RPC_HTTP_TIMEOUT_MS = 9_000;
export const REDACTED_VALUE = '***REDACTED***';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

export const PARAM_VALUE_TYPES = ['string', 'integer', 'number', 'boolean', 'array'] as const;

export type ParamValueType = (typeof PARAM_VALUE_TYPES)[number];

export interface KeyValueRow {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  type?: ParamValueType;
  description?: string;
  required?: boolean;
}
