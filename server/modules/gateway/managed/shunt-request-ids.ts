/**
 * @file 为托管 Shunt 模型响应补齐请求关联标识并在回环层归一化 MCP 延迟加载请求体。
 * @implementation 向经宿主身份核验的回环 Shunt 转发认证请求，在 POST /v1/messages* 上有界读取请求体、剥离 DeferredToolPlaceholder/defer_loading 与 tool-search 实验头、展开 tool_reference 并重算 Content-Length，响应侧保持零缓冲流式透传与 request-id 补齐。
 * @updated 2026-12-31T15:35:00+08:00
 */
import { randomUUID } from 'node:crypto';
import {
  Agent,
  createServer,
  request,
  type IncomingHttpHeaders,
  type IncomingMessage,
} from 'node:http';
import { pipeline } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import type { AppConfig } from '#shared/types.js';
import {
  isVerifiedManagedShuntGateway,
  MAX_REQUEST_BODY_BYTES,
  rewriteDeferredAnthropicPayload,
  stripDeferredToolSearchBetas,
} from '#server/modules/providers/index.js';

const hopHeaders = [
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

function forwardHeaders(source: IncomingHttpHeaders) {
  const headers = { ...source };
  for (const name of source.connection?.split(',') ?? []) delete headers[name.trim().toLowerCase()];
  for (const name of hopHeaders) delete headers[name];
  return headers;
}

class PayloadTooLargeError extends Error {}

async function readBoundedBody(incoming: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of incoming) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > MAX_REQUEST_BODY_BYTES) throw new PayloadTooLargeError();
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total);
}

function rewriteMessagesBodyBuffer(
  rawBuf: Buffer,
  contentEncoding: string | undefined,
): { body: Buffer; rewritten: boolean } {
  const normalizedEncoding = contentEncoding?.trim().toLowerCase();
  let jsonText: string;
  if (!normalizedEncoding || normalizedEncoding === 'identity') {
    jsonText = rawBuf.toString('utf8');
  } else if (normalizedEncoding === 'gzip') {
    try {
      jsonText = gunzipSync(rawBuf, { maxOutputLength: MAX_REQUEST_BODY_BYTES }).toString('utf8');
    } catch {
      return { body: rawBuf, rewritten: false };
    }
  } else {
    return { body: rawBuf, rewritten: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { body: rawBuf, rewritten: false };
  }

  const next = rewriteDeferredAnthropicPayload(parsed);
  if (next === parsed) return { body: rawBuf, rewritten: false };
  return { body: Buffer.from(JSON.stringify(next), 'utf8'), rewritten: true };
}

export async function openManagedShuntRequestIds(
  config: AppConfig,
  token: string,
  signal: AbortSignal,
) {
  if (!isVerifiedManagedShuntGateway(config.gateway, config.managedGateway, token)) return;
  signal.throwIfAborted();
  const destination = new URL(config.gateway);
  const agent = new Agent({ keepAlive: true, maxFreeSockets: 2 });
  const auth = `Bearer ${token}`;
  const server = createServer((incoming, outgoing) => {
    const path = incoming.url;
    if (
      !path?.startsWith('/') ||
      path.startsWith('//') ||
      (incoming.headers.authorization !== auth && incoming.headers['x-api-key'] !== token)
    ) {
      outgoing.writeHead(404, { connection: 'close' }).end();
      return;
    }
    const pathname = path.split('?', 1)[0];
    const shouldInspectMessagesPayload =
      incoming.method === 'POST' &&
      (pathname === '/v1/messages' || pathname === '/v1/messages/count_tokens');

    const dispatchUpstream = (bodyBuffer?: Buffer, rewritten = false) => {
      const reqHeaders: IncomingHttpHeaders = {
        ...forwardHeaders(incoming.headers),
        host: destination.host,
      };
      if (shouldInspectMessagesPayload) {
        const cleanedBeta = stripDeferredToolSearchBetas(reqHeaders['anthropic-beta']);
        if (cleanedBeta === undefined) delete reqHeaders['anthropic-beta'];
        else reqHeaders['anthropic-beta'] = cleanedBeta;
      }
      if (bodyBuffer !== undefined && rewritten) {
        delete reqHeaders['content-encoding'];
        reqHeaders['content-length'] = String(bodyBuffer.byteLength);
      } else if (bodyBuffer !== undefined && reqHeaders['content-length'] !== undefined) {
        reqHeaders['content-length'] = String(bodyBuffer.byteLength);
      }

      const upstream = request({
        agent,
        hostname: destination.hostname,
        port: destination.port || 80,
        method: incoming.method,
        path,
        headers: reqHeaders,
      });
      incoming.once('error', () => upstream.destroy());
      incoming.once('close', () => {
        if (!incoming.complete) upstream.destroy();
      });
      outgoing.once('close', () => {
        if (!outgoing.writableFinished) upstream.destroy();
      });
      upstream.once('error', () => {
        if (outgoing.headersSent) outgoing.destroy();
        else if (!outgoing.destroyed) outgoing.writeHead(502).end();
      });
      upstream.once('response', (response) => {
        if (outgoing.destroyed) {
          response.destroy();
          return;
        }
        const status = response.statusCode ?? 502;
        const headers = forwardHeaders(response.headers);
        const id = headers['request-id'];
        if (
          incoming.method === 'POST' &&
          pathname === '/v1/messages' &&
          status >= 200 &&
          status < 300 &&
          (typeof id !== 'string' || !id.trim() || id.length > 256)
        )
          headers['request-id'] = `req_atelier_${randomUUID()}`;
        outgoing.writeHead(status, headers).flushHeaders();
        pipeline(response, outgoing, () => {});
      });
      if (bodyBuffer !== undefined) {
        upstream.end(bodyBuffer);
      } else {
        incoming.pipe(upstream);
      }
    };

    if (!shouldInspectMessagesPayload) {
      dispatchUpstream();
      return;
    }

    void readBoundedBody(incoming).then(
      (rawBuf) => {
        if (outgoing.destroyed) return;
        const contentEncoding =
          typeof incoming.headers['content-encoding'] === 'string'
            ? incoming.headers['content-encoding']
            : undefined;
        const { body, rewritten } = rewriteMessagesBodyBuffer(rawBuf, contentEncoding);
        dispatchUpstream(body, rewritten);
      },
      (error: unknown) => {
        if (outgoing.destroyed || outgoing.headersSent) {
          outgoing.destroy();
          return;
        }
        if (error instanceof PayloadTooLargeError) {
          outgoing.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' }).end(
            JSON.stringify({
              type: 'error',
              error: { type: 'request_too_large', message: 'Request body exceeds 32 MiB limit.' },
            }),
          );
          return;
        }
        outgoing.writeHead(400, { connection: 'close' }).end();
      },
    );
  });
  server.on('connect', (_request, socket) => socket.destroy());
  server.on('upgrade', (_request, socket) => socket.destroy());

  let closed: Promise<void> | undefined;
  function close() {
    return (closed ??= new Promise<void>((done) => {
      signal.removeEventListener('abort', onAbort);
      server.close(() => done());
      server.closeAllConnections();
      agent.destroy();
    }));
  }
  function onAbort() {
    void close();
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
    signal.addEventListener('abort', onAbort, { once: true });
    signal.throwIfAborted();
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing Shunt relay address');
    return { origin: `http://127.0.0.1:${address.port}`, close };
  } catch (error) {
    await close();
    throw error;
  }
}
