/**
 * @file 请求当前网关的托管网页搜索，并验证结果网址。
 * @implementation 通过统一模型解析器与 LlmClient 调用托管搜索，兼容思考模型并校验返回来源的真实域名。
 * @updated 2026-11-30T08:45:00-06:00
 */
import { z } from 'zod';
import { AppError, type AppConfig } from '../shared/types.js';
import { defaultLlmClient, LlmError } from './modules/providers/llm-client.js';
import { resolveGatewayToken, resolveModelTarget } from './modules/providers/resolver.js';

export const gatewayToken = resolveGatewayToken;

export const gatewaySearchArgs = {
  query: z.string().trim().min(1).max(500),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
      '请填写网站域名，例如 baidu.com。',
    ),
};

const sourceSchema = z.object({
  url: z.string().max(4096),
  title: z.string().max(1000).nullable().optional(),
  cited_text: z.string().max(8000).optional(),
});

const searchBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('server_tool_use'), name: z.string() }),
  z.object({
    type: z.literal('web_search_tool_result'),
    content: z.union([z.array(z.unknown()), z.object({ error_code: z.string().optional() })]),
  }),
  z.object({
    type: z.literal('text'),
    text: z.string(),
    citations: z.array(z.unknown()).nullable().optional(),
  }),
  z.object({ type: z.literal('thinking') }),
  z.object({ type: z.literal('redacted_thinking') }),
]);

const responseContentSchema = z.array(searchBlockSchema);

export async function searchGateway(
  config: AppConfig,
  input: z.infer<z.ZodObject<typeof gatewaySearchArgs>>,
  signal: AbortSignal,
) {
  const { query, domain } = z.object(gatewaySearchArgs).parse(input);
  const target = resolveModelTarget(config);
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(45_000)]);
  let response;
  try {
    response = await defaultLlmClient.send({
      target,
      taskKind: 'utility',
      maxTokens: 1200,
      messages: [
        {
          role: 'user',
          content: `在 ${domain} 域名范围内联网搜索。返回几条可核对的结果，每一条都必须带托管搜索给出的原始引用网址。不要使用其他网站。用户查询：${query}`,
        },
      ],
      tools: [
        { type: 'web_search_20250305', name: 'web_search', max_uses: 1, allowed_domains: [domain] },
      ],
      signal: requestSignal,
    });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof LlmError && error.kind === 'http') {
      const detail = error.details.upstreamMessage ? `：${error.details.upstreamMessage}` : '';
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `当前模型网关的网页搜索失败（HTTP ${error.details.httpStatus ?? 'unknown'}）${detail}。`,
        502,
      );
    }
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', '当前模型网关的网页搜索失败。', 502);
  }

  signal.throwIfAborted();
  const parsed = responseContentSchema.safeParse(response.content);
  if (
    !parsed.success ||
    !parsed.data.some((block) => block.type === 'server_tool_use' && block.name === 'web_search')
  ) {
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', '当前模型网关没有返回网页搜索调用。', 502);
  }

  const sources = new Map<string, { url: string; title: string; excerpt?: string }>();
  for (const block of parsed.data) {
    if (block.type === 'web_search_tool_result' && !Array.isArray(block.content)) {
      throw new AppError('GATEWAY_SEARCH_FAILED', '当前模型网关未能完成网页搜索。', 502);
    }
    const candidates =
      block.type === 'text'
        ? (block.citations ?? [])
        : block.type === 'web_search_tool_result'
          ? block.content
          : [];
    if (!Array.isArray(candidates)) continue;
    for (const candidate of candidates) {
      const source = sourceSchema.safeParse(candidate);
      if (!source.success) continue;
      let url: URL;
      try {
        url = new URL(source.data.url);
      } catch {
        continue;
      }
      const host = url.hostname.toLowerCase().replace(/\.$/, '');
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        (host !== domain && !host.endsWith(`.${domain}`))
      )
        continue;
      sources.set(url.href, {
        url: url.href,
        title: source.data.title || host,
        ...(source.data.cited_text ? { excerpt: source.data.cited_text.slice(0, 800) } : {}),
      });
    }
  }
  return {
    query,
    domain,
    sources: [...sources.values()].slice(0, 12),
    ...(sources.size ? {} : { message: `已执行搜索，网关未返回可以核对的 ${domain} 域名来源。` }),
  };
}
