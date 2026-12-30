/**
 * @file 启动安装验收所需的离线回环服务器与夹具编排。
 * @implementation 处理内置浏览器、全工具自动化 MCP、队列、实时插入、文档读取等模型请求路由，并托管本地测试网页与附件下载端点。
 * @updated 2026-12-29T21:13:00-06:00
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { array, errorText, record } from '../contracts.mjs';
import {
  alternateModel,
  automaticFollowupAnswer,
  automaticFollowupPrompt,
  automaticMcpName,
  automaticMcpResult,
  automaticMcpTool,
  automaticPrompt,
  automaticToolCount,
  browserClickLabel,
  browserDownloadBody,
  browserDownloadLabel,
  browserDownloadPath,
  browserEditPrompt,
  browserReadPrompt,
  browserTitle,
  chatLinkLabel,
  chatLinkPath,
  documentAnswer,
  documentPrompt,
  documentReadId,
  liveAnswer,
  liveInitial,
  liveInserted,
  model,
  prompt,
  queueAnswers,
  queuePrompts,
  queueWithdrawn,
  receipt,
  receiptName,
  toolUseId,
  type FixtureEvidence,
  type Fixtures,
} from './constants.mjs';
import {
  automaticMessage,
  browserMessage,
  closeServer,
  listen,
  samplePdf,
  streamMessage,
  toolResultText,
} from './protocol.mjs';

async function approvalMcp(
  req: IncomingMessage,
  res: ServerResponse,
  evidence: FixtureEvidence,
): Promise<void> {
  const server = new McpServer({ name: automaticMcpName, version: '1.0.0' });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  server.registerTool(
    automaticMcpTool,
    { description: 'Record an isolated installed smoke invocation; project approval is required.' },
    async () => {
      evidence.automatic.mcpCalls++;
      return { content: [{ type: 'text', text: automaticMcpResult }] };
    },
  );
  res.once('close', () => {
    void server.close().catch((error: unknown) => evidence.errors.push(errorText(error)));
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch (error) {
    evidence.errors.push(errorText(error));
    if (!res.headersSent) res.writeHead(500);
    res.end();
    await server.close();
  }
}

export async function fixtures(): Promise<Fixtures> {
  const evidence: FixtureEvidence = {
    healthMode: 'offline',
    gatewayStopped: false,
    requests: 0,
    toolResultReturned: false,
    pdfRequests: 0,
    browserDownloadRequests: 0,
    queueRequests: [],
    liveRequests: [],
    documentRequests: 0,
    nativeBrowser: {
      readRequests: 0,
      editRequests: 0,
      calls: [],
      initialRef: null,
      refreshedRef: null,
      clickResultReturned: false,
      screenshotArtifactId: null,
    },
    automatic: {
      requests: 0,
      calls: [],
      clickResultReturned: false,
      writeResultReturned: false,
      mcpResultReturned: false,
      mcpCalls: 0,
    },
    errors: [],
  };
  let queueFirst: ServerResponse | undefined;
  let siteUrl: string;
  const gateway = createServer((req, res) => {
    void (async () => {
      try {
        const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
        if (req.method === 'GET' && path === '/health') {
          res.writeHead(evidence.healthMode === 'offline' ? 503 : 200, {
            'Content-Type': 'application/json',
          });
          res.end('{}');
          return;
        }
        if (req.method === 'GET' && path === '/routes') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              data: [{ model: alternateModel, provider: 'fixture' }],
            }),
          );
          return;
        }
        assert.equal(req.method, 'POST');
        assert.equal(path, '/v1/messages');
        assert.equal(evidence.healthMode, 'online');
        let bytes = 0;
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          const buffer = Buffer.from(chunk as Uint8Array);
          bytes += buffer.length;
          assert.ok(bytes < 2 * 1024 * 1024, 'Fixture request exceeds 2 MiB');
          chunks.push(buffer);
        }
        const request = record(
          JSON.parse(Buffer.concat(chunks).toString()) as unknown,
          'model request',
        );
        assert.equal(request.stream, true);
        const messages = array(request.messages, 'messages').map((value) =>
          record(value, 'message'),
        );
        const conversation = JSON.stringify(messages);
        const userMessage = messages.findLast((item) => item.role === 'user');
        const latestUser = JSON.stringify(userMessage ?? {});
        const documentReceipt =
          Array.isArray(userMessage?.content) &&
          userMessage.content.some(
            (block: unknown) =>
              typeof block === 'object' &&
              block !== null &&
              'type' in block &&
              block.type === 'tool_result' &&
              'tool_use_id' in block &&
              block.tool_use_id === documentReadId,
          );
        const currentTask = latestUser.split('用户本轮任务：').at(-1) ?? '';
        if (currentTask.includes(liveInserted)) {
          evidence.liveRequests.push(liveInserted);
          assert.deepEqual(evidence.liveRequests, [liveInitial, liveInserted]);
          streamMessage(res, undefined, liveAnswer);
          return;
        }
        if (currentTask.includes(liveInitial)) {
          evidence.liveRequests.push(liveInitial);
          streamMessage(res, undefined, 'Partial reply before insertion.', model, true);
          return;
        }
        if (currentTask.includes(documentPrompt) || documentReceipt) {
          if (++evidence.documentRequests === 1) {
            const path = /\/[^"\\\s]*\/sheet-0002\.txt/u.exec(latestUser)?.[0];
            assert.ok(path, 'SDK receives a local file reference for the target sheet');
            streamMessage(res, {
              id: documentReadId,
              name: 'Read',
              input: { file_path: path, limit: 16 },
            });
          } else {
            assert.equal(evidence.documentRequests, 2);
            assert.match(toolResultText(messages, documentReadId), /last-hiring-record/u);
            streamMessage(res, undefined, documentAnswer);
          }
          return;
        }
        assert.ok(!currentTask.includes(queueWithdrawn), 'Withdrawn input must not reach SDK');
        const queueStage = queuePrompts.findIndex((text) => currentTask.includes(text));
        const queueAnswer = queueAnswers[queueStage];
        const queuePrompt = queuePrompts[queueStage];
        if (queueAnswer && queuePrompt) {
          assert.equal(
            evidence.queueRequests.length,
            queueStage,
            'Queue requests must arrive in FIFO order',
          );
          if (queueStage > 0)
            assert.ok(
              conversation.includes(queueAnswers[queueStage - 1] ?? ''),
              'Queued turn must have prior answer',
            );
          assert.ok(
            queuePrompts.slice(queueStage + 1).every((prompt) => !conversation.includes(prompt)),
            'Future messages stay out of current model history',
          );
          evidence.queueRequests.push(queuePrompt);
          if (queueStage === 0) queueFirst = res;
          else streamMessage(res, undefined, queueAnswer);
          return;
        }
        if (conversation.includes(automaticFollowupPrompt)) {
          assert.equal(
            request.model,
            alternateModel,
            'The next SDK request uses the selected model',
          );
          assert.equal(record(request.output_config).effort, 'xhigh');
          assert.equal(++evidence.automatic.requests, automaticToolCount + 2);
          streamMessage(
            res,
            undefined,
            `${automaticFollowupAnswer}\n\n[${chatLinkLabel}](${siteUrl}${chatLinkPath})`,
            alternateModel,
          );
          return;
        }
        assert.equal(request.model, model);
        if (conversation.includes(automaticPrompt)) {
          automaticMessage(res, request, messages, evidence.automatic, siteUrl);
          return;
        }
        if (conversation.includes(browserReadPrompt) || conversation.includes(browserEditPrompt)) {
          browserMessage(
            res,
            request,
            messages,
            evidence.nativeBrowser,
            siteUrl,
            conversation.includes(browserEditPrompt),
          );
          return;
        }
        assert.ok(conversation.includes(prompt), 'Task must reach packaged CLI');
        evidence.requests++;
        assert.ok(evidence.requests <= 2, 'Expected tool call followed by final reply only');
        if (evidence.requests === 1) {
          const tools = array(request.tools, 'SDK tools').map((value) => record(value, 'tool'));
          assert.ok(
            tools.some((tool) => tool.name === 'mcp__atelier__publish_artifact'),
            'Packaged CLI must advertise real controlled tool',
          );
          assert.ok(
            !tools.some((tool) => tool.name === 'mcp__atelier__run_command'),
            'Unavailable command tool must not be advertised',
          );
          // Project browser access defaults to enabled (DesktopBrowserAccess.read),
          // so browser tools are advertised for a fresh project; revocation is
          // verified later through the browser access API in nativeBrowserSdk.
        } else {
          const blocks = messages
            .flatMap((message) =>
              Array.isArray(message.content) ? (message.content as unknown[]) : [],
            )
            .map((value) => record(value, 'content block'));
          const result = blocks.find(
            (block) => block.type === 'tool_result' && block.tool_use_id === toolUseId,
          );
          assert.ok(
            result && !result.is_error,
            'Real tool result must return through packaged SDK',
          );
          assert.ok(
            JSON.stringify(result).includes(receiptName),
            'Tool result must identify saved receipt',
          );
          evidence.toolResultReturned = true;
        }
        streamMessage(
          res,
          evidence.requests === 1
            ? {
                id: toolUseId,
                name: 'mcp__atelier__publish_artifact',
                input: { name: receiptName, content: receipt },
              }
            : undefined,
        );
      } catch (error) {
        evidence.errors.push(errorText(error));
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            type: 'error',
            error: {
              type: 'invalid_request_error',
              message: 'Offline acceptance fixture rejected request',
            },
          }),
        );
      }
    })();
  });
  const site = createServer((req, res) => {
    // Leave the response pending so Chromium times out before committing a new page.
    if (req.url === '/browser-stalled') return;
    if (req.url === '/mcp') {
      void approvalMcp(req, res, evidence).catch((error: unknown) =>
        evidence.errors.push(errorText(error)),
      );
      return;
    }
    if (req.url === '/sample.pdf') {
      evidence.pdfRequests++;
      res.writeHead(200, { 'Content-Type': 'application/pdf' });
      res.end(samplePdf());
      return;
    }
    if (req.url === browserDownloadPath) {
      evidence.browserDownloadRequests++;
      res.writeHead(200, {
        'Content-Type': 'application/vnd.ms-excel',
        'Content-Length': Buffer.byteLength(browserDownloadBody),
      });
      const midpoint = browserDownloadBody.length >> 1;
      res.write(browserDownloadBody.subarray(0, midpoint));
      const timer = setTimeout(() => res.end(browserDownloadBody.subarray(midpoint)), 1800);
      res.once('close', () => clearTimeout(timer));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (req.url === '/browser' || req.url === '/browser-automatic') {
      res.end(`<!doctype html><html><head><title>${browserTitle}</title></head>
<body data-agent-clicks="0" style="background:#e6f4eb;font:20px sans-serif;padding:24px">
<h1>${browserTitle}</h1>
<label>Browser handoff input <input oninput="document.getElementById('handoff').textContent='Human input: '+this.value"></label>
<p id="handoff">Awaiting human handoff</p>
<button onclick="document.body.dataset.agentClicks=String(Number(document.body.dataset.agentClicks)+1);document.getElementById('result').textContent='Browser action completed';document.getElementById('paint').style.background='#0000ff'">${browserClickLabel}</button>
<p id="result">Browser action pending</p><div id="paint" style="width:170px;height:140px"></div>
</body></html>`);
      return;
    }
    res.end(
      `<!doctype html><html><head><title>Installed native fixture</title></head><body style="background:#e6f4eb;font:24px sans-serif;padding:32px"><h1>Installed native fixture</h1><label>Fixture input <input autofocus></label><p><a href="${browserDownloadPath}" target="_blank">${browserDownloadLabel}</a></p></body></html>`,
    );
  });
  try {
    siteUrl = await listen(site);
    return {
      evidence,
      gatewayUrl: await listen(gateway),
      siteUrl,
      releaseQueueFirst() {
        assert.ok(
          queueFirst && !queueFirst.writableEnded,
          'Initial queue request is still pending',
        );
        streamMessage(queueFirst, undefined, queueAnswers[0]);
      },
      async disconnectGateway() {
        await closeServer(gateway);
        evidence.healthMode = 'offline';
        evidence.gatewayStopped = true;
      },
      async close() {
        for (const server of [site, gateway]) await closeServer(server);
      },
    };
  } catch (error) {
    gateway.close();
    site.close();
    throw error;
  }
}
