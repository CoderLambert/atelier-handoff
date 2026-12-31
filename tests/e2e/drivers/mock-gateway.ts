/**
 * @file 提供本地零外网 HTTP 网关与出站请求替身服务。
 * @implementation 绑定 127.0.0.1 随机空闲端口，提供探测与回显，仅响应带测试标记的规则复核及两条项目学习样本，记录请求供断言。
 * @updated 2027-01-01T01:45:00+08:00
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import { ruleReviewDraftSchema, ruleReviewPreviewSchema } from '#shared/memory/rule-review.js';
import type { MockGatewayHandle, MockGatewayRequestRecord } from '#e2e/contracts/runtime.js';

async function readRequestBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body, 'utf8'),
  });
  res.end(body);
}

const utilityRequest = z.object({
  stream: z.literal(false).optional(),
  tools: z.never().optional(),
  tool_choice: z.never().optional(),
  messages: z.tuple([z.strictObject({ role: z.literal('user'), content: z.string() })]),
});
const reviewRequest = utilityRequest.extend({
  system: z.string().startsWith('Atelier rule review v1.'),
});
const reviewData = ruleReviewDraftSchema.pick({ content: true, locale: true }).extend({
  title: z.literal('E2E rule review: npm'),
  evidence: ruleReviewPreviewSchema.shape.evidence,
});

function reviewReply(body: string) {
  if (!body.includes('Atelier rule review v1.')) return;
  try {
    const { messages } = reviewRequest.parse(JSON.parse(body));
    const { evidence } = reviewData.parse(JSON.parse(messages[0].content));
    const rule = evidence.find(
      (item) => item.source.includes('AGENTS.md') && item.excerpt.includes('Use npm'),
    );
    if (!rule) return;
    const text = JSON.stringify({
      suggestion: 'Use npm and commit the updated lockfile.',
      findings: [
        {
          evidenceId: rule.id,
          relation: 'overlap',
          explanation: 'Both rules specify npm for installation.',
        },
      ],
    });
    return { stop_reason: 'end_turn', content: [{ type: 'text', text }] };
  } catch {
    return;
  }
}

export const learningExamples = [
  '每次你都说一大堆背景，我还得翻到最后看建议。',
  '你先告诉我推荐哪一个。',
] as const;
const learningRequest = utilityRequest.extend({
  system: z.string().startsWith('Atelier preference learning v1.'),
  max_tokens: z.literal(160),
});
const learningData = z.strictObject({ text: z.enum(learningExamples) });

function learningReply(body: string) {
  if (!body.includes('Atelier preference learning v1.')) return;
  try {
    const { messages } = learningRequest.parse(JSON.parse(body));
    learningData.parse(JSON.parse(messages[0].content));
    const text = JSON.stringify({
      choice: 'conclusion',
      signal: 'correction',
      explicit: false,
      confidence: 0.98,
    });
    return { stop_reason: 'end_turn', content: [{ type: 'text', text }] };
  } catch {
    return;
  }
}

export async function startMockGateway(): Promise<MockGatewayHandle> {
  const records: MockGatewayRequestRecord[] = [];

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const method = req.method ?? 'GET';
        const url = req.url ?? '/';
        const body = await readRequestBody(req);
        records.push({
          method,
          url,
          headers: { ...req.headers },
          body,
        });

        if (url === '/health' || url === '/api/health') {
          sendJson(res, 200, { ok: true, mode: 'e2e-mock-gateway' });
          return;
        }

        if (method === 'POST' && url === '/v1/messages') {
          const reply = reviewReply(body) ?? learningReply(body);
          if (reply) return sendJson(res, 200, reply);
        }

        if (url === '/v1/models') {
          sendJson(res, 200, { object: 'list', data: [] });
          return;
        }

        if (url.startsWith('/e2e/echo')) {
          sendJson(res, 200, {
            ok: true,
            method,
            url,
            receivedAuthHeader: typeof req.headers.authorization === 'string',
            receivedApiKeyHeader: typeof req.headers['x-api-key'] === 'string',
            marker: 'mock-echo-ok',
          });
          return;
        }

        sendJson(res, 404, { ok: false, error: 'not_found', path: url });
      } catch (error) {
        if (!res.headersSent) {
          const message = error instanceof Error ? error.message : String(error);
          sendJson(res, 500, { ok: false, error: 'mock_gateway_error', message });
        } else {
          res.end();
        }
      }
    })();
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind E2E mock gateway on loopback address.');
  }

  const origin = `http://127.0.0.1:${String(address.port)}`;

  return {
    origin,
    get requests() {
      return records;
    },
    clearRequests() {
      records.length = 0;
    },
    async close() {
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
    },
  };
}
