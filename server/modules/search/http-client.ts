/**
 * @file 联网搜索受限体积 JSON 请求客户端与托管搜索提示词构造。
 * @implementation 封装禁用重定向、脱敏错误与响应字节上限保护的 JSON 拉取以及统一托管搜索提示词模板。
 * @updated 2026-12-26T10:10:00-06:00
 */
import { AppError } from '#shared/types.js';
import {
  parseUpstreamErrorBody,
  readBoundedResponseBytes,
  redactTokenAndSecrets,
} from '#server/modules/providers/index.js';
import {
  MAX_SEARCH_RESPONSE_BYTES,
  TIME_RANGE_ZH,
  type GatewaySearchTimeRange,
  type GatewaySearchTopic,
} from './types.js';

export async function fetchJsonBackend(
  label: string,
  url: string | URL,
  init: RequestInit,
  signal: AbortSignal,
  secretToRedact?: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: 'error', signal });
  } catch (error) {
    signal.throwIfAborted();
    const detail =
      error instanceof Error
        ? redactTokenAndSecrets(error.message, secretToRedact).slice(0, 300)
        : '';
    throw new AppError(
      'GATEWAY_SEARCH_UNAVAILABLE',
      `${label} 网页搜索网络请求失败${detail ? `：${detail}` : ''}。`,
      502,
    );
  }

  if (!response.ok) {
    const err = await parseUpstreamErrorBody(response);
    signal.throwIfAborted();
    const rawDetail = err.upstreamMessage
      ? redactTokenAndSecrets(err.upstreamMessage, secretToRedact).slice(0, 400)
      : '';
    throw new AppError(
      'GATEWAY_SEARCH_UNAVAILABLE',
      `${label} 网页搜索失败（HTTP ${response.status}）${rawDetail ? `：${rawDetail}` : ''}。`,
      502,
    );
  }

  const rawBody = await readBoundedResponseBytes(response, MAX_SEARCH_RESPONSE_BYTES);
  signal.throwIfAborted();
  if (!rawBody.ok) {
    throw new AppError(
      'GATEWAY_SEARCH_UNAVAILABLE',
      `${label} 网页搜索返回超出限制或无效流。`,
      502,
    );
  }
  try {
    return JSON.parse(rawBody.text);
  } catch {
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', `${label} 网页搜索响应不是有效 JSON。`, 502);
  }
}

export function buildHostedSearchPrompt(
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  topic: GatewaySearchTopic,
  searchedAt: string,
): string {
  const scope = domain
    ? `在 site:${domain} 域名范围内联网搜索以下内容，并引用来自 ${domain} 的原始网页来源。不要使用其他网站。`
    : '联网搜索以下内容，并返回可核对的原始网页来源。';
  const recency = timeRange ? `优先检索最近 ${TIME_RANGE_ZH[timeRange]} 内的最新信息。` : '';
  const channel = topic === 'news' ? '重点关注近期权威新闻、官方公告与版本发布动态。' : '';
  return `当前日期：${searchedAt}。${scope}${recency}${channel}请用 3-5 条极简要点列出最相关的核实事实与日期，不要展开长文。\n用户查询：${query}`;
}
