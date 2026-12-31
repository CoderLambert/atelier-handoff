/**
 * @file 内置按需回环 Anthropic /v1/messages → Vercel AI SDK 轻量协议桥。
 * @implementation 仅对非 anthropic-messages 协议按需监听 127.0.0.1 随机端口，使用单次随机 Bearer Token 鉴权并拒绝 connect/upgrade，对消息与 count_tokens 统一应用延迟加载裁剪并委托 bridge/ 子模块完成 JSON/SSE 映射。
 * @updated 2026-12-31T15:35:00+08:00
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { generateText, streamText } from 'ai';
import { SKIP_THOUGHT_SIGNATURE_VALIDATOR } from './adapters/google-gemini.js';
import { getProviderAdapter } from './adapters/registry.js';
import { createAiSdkModel } from './ai-sdk-transports.js';
import {
  rewriteDeferredAnthropicPayload,
  stripDeferredToolSearchBetas,
} from './bridge/deferred-tools.js';
import {
  estimateInputTokens,
  formatSanitizedAnthropicError,
  isAuthorized,
  readJsonBody,
  writeJson,
  writeSseEvent,
} from './bridge/helpers.js';
import { normalizeAnthropicBridgeRequest } from './bridge/request-converter.js';
import { buildAnthropicJsonMessage, streamAnthropicSseResponse } from './bridge/response-mapper.js';
import {
  MAX_REQUEST_BODY_BYTES,
  type AnthropicBridgeHandle,
  type OpenAnthropicBridgeOptions,
} from './bridge/types.js';
import type { ResolvedModelTarget } from './resolver.js';

export {
  MAX_REQUEST_BODY_BYTES,
  SKIP_THOUGHT_SIGNATURE_VALIDATOR,
  formatSanitizedAnthropicError,
  normalizeAnthropicBridgeRequest,
  rewriteDeferredAnthropicPayload,
  stripDeferredToolSearchBetas,
};
export type { AnthropicBridgeHandle, OpenAnthropicBridgeOptions };

export async function openAnthropicBridge(
  target: ResolvedModelTarget,
  signal: AbortSignal,
  options: OpenAnthropicBridgeOptions = {},
): Promise<AnthropicBridgeHandle> {
  signal.throwIfAborted();
  const bridgeToken = randomBytes(32).toString('hex');
  const adapter =
    target.protocol !== 'anthropic-messages' ? getProviderAdapter(target.protocol) : undefined;
  const sessionState = adapter?.createBridgeSessionState?.();
  const activeControllers = new Set<AbortController>();
  const modelFactory = options.modelFactory ?? createAiSdkModel;
  const runStreamText = options.streamTextFn ?? streamText;
  const runGenerateText = options.generateTextFn ?? generateText;

  const handleRequest = async (incoming: IncomingMessage, outgoing: ServerResponse) => {
    const requestId = `req_atelier_bridge_${randomUUID()}`;
    if (!isAuthorized(incoming, bridgeToken)) {
      writeJson(
        outgoing,
        401,
        {
          type: 'error',
          error: { type: 'authentication_error', message: 'Invalid bridge token.' },
        },
        requestId,
      );
      return;
    }

    let pathname = '';
    try {
      pathname = new URL(incoming.url ?? '/', 'http://127.0.0.1').pathname;
    } catch {
      writeJson(
        outgoing,
        400,
        {
          type: 'error',
          error: { type: 'invalid_request_error', message: 'Invalid request URL.' },
        },
        requestId,
      );
      return;
    }

    if (incoming.method === 'POST' && pathname === '/v1/messages/count_tokens') {
      try {
        const rawBody = rewriteDeferredAnthropicPayload(await readJsonBody(incoming));
        writeJson(outgoing, 200, { input_tokens: estimateInputTokens(rawBody) }, requestId);
      } catch (error) {
        const formatted = formatSanitizedAnthropicError(error, target.token);
        writeJson(outgoing, formatted.status, formatted.body, requestId);
      }
      return;
    }

    if (incoming.method !== 'POST' || pathname !== '/v1/messages') {
      writeJson(
        outgoing,
        404,
        { type: 'error', error: { type: 'not_found_error', message: 'Unsupported bridge route.' } },
        requestId,
      );
      return;
    }

    const reqController = new AbortController();
    activeControllers.add(reqController);
    const abortRequest = () => {
      if (!reqController.signal.aborted) reqController.abort();
    };
    if (signal.aborted) abortRequest();
    signal.addEventListener('abort', abortRequest, { once: true });
    incoming.once('close', () => {
      if (!incoming.complete) abortRequest();
    });
    outgoing.once('close', () => {
      if (!outgoing.writableFinished) abortRequest();
    });

    try {
      const rawBody = await readJsonBody(incoming);
      const normalized = normalizeAnthropicBridgeRequest(
        rawBody,
        target,
        sessionState,
        options.defaultEffort,
      );
      const model = modelFactory(target);
      const messageId = `msg_bridge_${randomUUID()}`;

      const commonCall = {
        model,
        ...(normalized.system !== undefined ? { system: normalized.system } : {}),
        messages: normalized.messages,
        ...(normalized.maxOutputTokens !== undefined
          ? { maxOutputTokens: normalized.maxOutputTokens }
          : {}),
        ...(normalized.temperature !== undefined ? { temperature: normalized.temperature } : {}),
        ...(normalized.topP !== undefined ? { topP: normalized.topP } : {}),
        ...(normalized.stopSequences ? { stopSequences: normalized.stopSequences } : {}),
        ...(normalized.tools ? { tools: normalized.tools } : {}),
        ...(normalized.toolChoice ? { toolChoice: normalized.toolChoice } : {}),
        ...(normalized.providerOptions ? { providerOptions: normalized.providerOptions } : {}),
        abortSignal: reqController.signal,
      };

      if (!normalized.stream) {
        const result = await runGenerateText(commonCall as Parameters<typeof generateText>[0]);
        writeJson(
          outgoing,
          200,
          buildAnthropicJsonMessage({
            messageId,
            modelId: normalized.modelId,
            result,
            sessionState,
          }),
          requestId,
        );
        return;
      }

      const streamResult = runStreamText(commonCall as Parameters<typeof streamText>[0]);
      await streamAnthropicSseResponse({
        streamResult,
        outgoing,
        requestId,
        messageId,
        modelId: normalized.modelId,
        upstreamToken: target.token,
        sessionState,
        signal: reqController.signal,
      });
    } catch (error) {
      if (reqController.signal.aborted || outgoing.destroyed) {
        if (!outgoing.destroyed && !outgoing.writableEnded) outgoing.destroy();
        return;
      }
      const formatted = formatSanitizedAnthropicError(error, target.token);
      if (!outgoing.headersSent) {
        writeJson(outgoing, formatted.status, formatted.body, requestId);
      } else {
        writeSseEvent(outgoing, 'error', formatted.body);
        outgoing.end();
      }
    } finally {
      signal.removeEventListener('abort', abortRequest);
      activeControllers.delete(reqController);
    }
  };

  const server = createServer((incoming, outgoing) => {
    void handleRequest(incoming, outgoing);
  });
  server.on('connect', (_request, socket) => socket.destroy());
  server.on('upgrade', (_request, socket) => socket.destroy());

  let closed: Promise<void> | undefined;
  function close() {
    return (closed ??= new Promise<void>((done) => {
      signal.removeEventListener('abort', onAbort);
      for (const controller of activeControllers) {
        if (!controller.signal.aborted) controller.abort();
      }
      activeControllers.clear();
      server.close(() => done());
      server.closeAllConnections();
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
    if (!address || typeof address === 'string') {
      throw new Error('Missing Anthropic bridge loopback address');
    }
    return {
      origin: `http://127.0.0.1:${address.port}`,
      token: bridgeToken,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
