/**
 * @file 提供离线夹具的协议编码、HTTP 监听与 PNG 校验辅助。
 * @implementation 封装 SSE 消息流、审批流、最小 PDF 生成、回环端口监听/关闭、工具结果文本提取以及截图蓝色像素统计。
 * @updated 2026-12-29T21:13:00-06:00
 */
import assert from 'node:assert/strict';
import type { Server, ServerResponse } from 'node:http';
import { inflateSync } from 'node:zlib';
import {
  array,
  browserSnapshot,
  record,
  string,
  type AutomaticFixtureEvidence,
  type BrowserFixtureEvidence,
} from '../contracts.mjs';
import {
  answer,
  automaticAnswer,
  automaticMcpName,
  automaticMcpResult,
  automaticMcpTool,
  automaticReceipt,
  automaticReceiptName,
  automaticToolCount,
  automaticToolIds,
  browserClickLabel,
  browserEditAnswer,
  browserManualValue,
  browserReadAnswer,
  browserTitle,
  browserToolIds,
  model,
  toolUseId,
} from './constants.mjs';

export function toolResultText(messages: Record<string, unknown>[], id: string): string {
  const result = messages
    .flatMap((message) => (Array.isArray(message.content) ? (message.content as unknown[]) : []))
    .map((value) => record(value, 'content block'))
    .find((block) => block.type === 'tool_result' && block.tool_use_id === id);
  assert.ok(result && !result.is_error, `Real SDK must return successful tool result ${id}`);
  if (typeof result.content === 'string') return result.content;
  return array(result.content, 'tool result content')
    .map((value) => {
      const block = record(value, 'tool result block');
      assert.equal(
        block.type,
        'text',
        'Native browser results must be text, without inline images',
      );
      return string(block.text);
    })
    .join('\n');
}

export function snapshotButton(messages: Record<string, unknown>[], id: string, url: string) {
  const raw = toolResultText(messages, id);
  const snapshot = browserSnapshot(raw);
  assert.equal(snapshot.url, url);
  assert.equal(snapshot.title, browserTitle);
  const button = snapshot.elements.find(
    (element) => element.role === 'button' && element.name === browserClickLabel,
  );
  assert.ok(button?.ref, 'Browser snapshot must contain a real clickable ref');
  return { snapshot: raw, ref: button.ref };
}

export function browserMessage(
  res: ServerResponse,
  request: Record<string, unknown>,
  messages: Record<string, unknown>[],
  evidence: BrowserFixtureEvidence,
  siteUrl: string,
  edit: boolean,
): void {
  const tools = array(request.tools, 'SDK tools').map((value) => string(record(value).name));
  for (const name of ['browser_navigate', 'browser_snapshot', 'browser_take_screenshot'])
    assert.ok(
      tools.includes(`mcp__atelier__${name}`),
      `Native read tool ${name} must be advertised`,
    );
  for (const name of ['browser_click', 'browser_type'])
    assert.equal(tools.includes(`mcp__atelier__${name}`), edit, `${name} is edit mode only`);
  const url = `${siteUrl}/browser`;
  const step = edit ? ++evidence.editRequests : ++evidence.readRequests;
  assert.ok(step <= (edit ? 5 : 4), 'Unexpected native browser model request');
  const invoke = (id: string, name: string, input: Record<string, unknown>) => {
    const fullName = `mcp__atelier__${name}`;
    evidence.calls.push({ name: fullName, input });
    streamMessage(res, { id, name: fullName, input });
  };
  if (!edit) {
    if (step === 1) return invoke(browserToolIds.navigate, 'browser_navigate', { url });
    if (step === 2) {
      assert.ok(toolResultText(messages, browserToolIds.navigate).includes(url));
      return invoke(browserToolIds.stalledNavigation, 'browser_navigate', {
        url: `${siteUrl}/browser-stalled`,
      });
    }
    if (step === 3) {
      const failure = messages
        .flatMap((message) =>
          Array.isArray(message.content) ? (message.content as unknown[]) : [],
        )
        .map((value) => record(value, 'content block'))
        .find((block) => block.tool_use_id === browserToolIds.stalledNavigation);
      assert.equal(failure?.is_error, true, 'The SDK must receive a real browser tool failure');
      assert.match(JSON.stringify(failure), /60 秒内未完成。原标签已保留。/u);
      return invoke(browserToolIds.initialSnapshot, 'browser_snapshot', {});
    }
    evidence.initialRef = snapshotButton(messages, browserToolIds.initialSnapshot, url).ref;
    streamMessage(res, undefined, browserReadAnswer);
    return;
  }
  if (step === 1) return invoke(browserToolIds.refreshedSnapshot, 'browser_snapshot', {});
  if (step === 2) {
    const { snapshot, ref } = snapshotButton(messages, browserToolIds.refreshedSnapshot, url);
    assert.ok(
      JSON.stringify(snapshot).includes(browserManualValue),
      'New observation must include the human handoff change',
    );
    assert.notEqual(ref, evidence.initialRef, 'Handoff must invalidate the original element refs');
    evidence.refreshedRef = ref;
    return invoke(browserToolIds.click, 'browser_click', { ref });
  }
  if (step === 3) {
    assert.ok(toolResultText(messages, browserToolIds.click).length > 0);
    evidence.clickResultReturned = true;
    return invoke(browserToolIds.confirmation, 'browser_snapshot', {});
  }
  if (step === 4) {
    const { snapshot } = snapshotButton(messages, browserToolIds.confirmation, url);
    assert.ok(JSON.stringify(snapshot).includes('Browser action completed'));
    return invoke(browserToolIds.screenshot, 'browser_take_screenshot', {});
  }
  const result = toolResultText(messages, browserToolIds.screenshot);
  const id = /\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/i.exec(result)?.[0];
  assert.ok(id, 'Screenshot tool result must identify its saved PNG artifact');
  evidence.screenshotArtifactId = id;
  streamMessage(res, undefined, browserEditAnswer);
}

export function automaticMessage(
  res: ServerResponse,
  request: Record<string, unknown>,
  messages: Record<string, unknown>[],
  evidence: AutomaticFixtureEvidence,
  siteUrl: string,
): void {
  const tools = array(request.tools, 'automatic SDK tools').map((value) => record(value));
  const external = tools.filter(
    (tool) =>
      string(tool.name).startsWith('mcp__atelier__external_') &&
      string(tool.description).includes(`${automaticMcpName}/${automaticMcpTool}`),
  );
  assert.equal(external.length, 1, 'The granted local approval MCP must reach the SDK');
  for (const name of ['browser_navigate', 'browser_snapshot', 'browser_click'])
    assert.ok(tools.some((tool) => tool.name === `mcp__atelier__${name}`));
  assert.ok(
    tools.some((tool) => tool.name === 'Write'),
    'Native controlled Write tool must reach the SDK',
  );
  const url = `${siteUrl}/browser-automatic`;
  const step = ++evidence.requests;
  assert.ok(step <= automaticToolCount + 1, 'Expected a long task followed by one final reply');
  const invoke = (id: string, name: string, input: Record<string, unknown>) => {
    evidence.calls.push({ name, input });
    streamMessage(res, { id, name, input });
  };
  if (step === 1)
    return invoke(automaticToolIds.navigate, 'mcp__atelier__browser_navigate', { url });
  if (step === 2) {
    assert.ok(toolResultText(messages, automaticToolIds.navigate).includes(url));
    return invoke(automaticToolIds.snapshot, 'mcp__atelier__browser_snapshot', {});
  }
  if (step === 3) {
    const { ref } = snapshotButton(messages, automaticToolIds.snapshot, url);
    return invoke(automaticToolIds.click, 'mcp__atelier__browser_click', { ref });
  }
  if (step === 4) {
    assert.ok(toolResultText(messages, automaticToolIds.click).length > 0);
    evidence.clickResultReturned = true;
    return invoke(automaticToolIds.confirmation, 'mcp__atelier__browser_snapshot', {});
  }
  if (step === 5) {
    const { snapshot } = snapshotButton(messages, automaticToolIds.confirmation, url);
    assert.ok(JSON.stringify(snapshot).includes('Browser action completed'));
    return invoke(automaticToolIds.write, 'Write', {
      file_path: automaticReceiptName,
      content: automaticReceipt,
    });
  }
  if (step === 6) {
    const written = toolResultText(messages, automaticToolIds.write);
    assert.ok(
      written.includes(automaticReceiptName),
      'Write result must identify the written receipt',
    );
    evidence.writeResultReturned = true;
    return invoke(automaticToolIds.mcp, string(external[0]?.name), { arguments: {} });
  }
  if (step === 7) {
    assert.ok(toolResultText(messages, automaticToolIds.mcp).includes(automaticMcpResult));
    assert.equal(evidence.mcpCalls, 1, 'Exactly one call must execute on the local MCP server');
    evidence.mcpResultReturned = true;
  } else {
    const { snapshot } = snapshotButton(messages, `toolu_installed_long_${step - 1}`, url);
    assert.ok(JSON.stringify(snapshot).includes('Browser action completed'));
  }
  if (step <= automaticToolCount)
    return invoke(`toolu_installed_long_${step}`, 'mcp__atelier__browser_snapshot', {});
  streamMessage(res, undefined, automaticAnswer);
}

export function samplePdf(): string {
  const stream = '0 0 1 rg 40 40 170 140 re f';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = pdf.length;
  return (
    pdf +
    `xref\n0 5\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Root 1 0 R /Size 5 >>\nstartxref\n${start}\n%%EOF\n`
  );
}

let messageSequence = 0;

export function streamMessage(
  res: ServerResponse,
  tool?: { id: string; name: string; input: Record<string, unknown> },
  text = answer,
  responseModel = model,
  hold = false,
): void {
  const invokeTool = tool !== undefined;
  const sequence = ++messageSequence;
  const usage = {
    input_tokens: 12,
    output_tokens: 8,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  };
  const events = [
    {
      type: 'message_start',
      message: {
        id: `msg_installed_${sequence}`,
        type: 'message',
        role: 'assistant',
        model: responseModel,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { ...usage, output_tokens: 0 },
      },
    },
    {
      type: 'content_block_start',
      index: 0,
      content_block: invokeTool
        ? { type: 'tool_use', id: tool.id, name: tool.name, input: {} }
        : { type: 'text', text: '' },
    },
    {
      type: 'content_block_delta',
      index: 0,
      delta: invokeTool
        ? {
            type: 'input_json_delta',
            partial_json: JSON.stringify(tool.input),
          }
        : { type: 'text_delta', text },
    },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: invokeTool ? 'tool_use' : 'end_turn', stop_sequence: null },
      usage,
    },
    { type: 'message_stop' },
  ];
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'request-id': `req_installed_${sequence}`,
  });
  for (const event of hold ? events.slice(0, 3) : events)
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  if (!hold) res.end();
}

export function streamFixtureApproval(res: ServerResponse): void {
  streamMessage(res, {
    id: toolUseId,
    name: 'mcp__atelier__write_file',
    input: {
      path: 'approval-fixture.txt',
      content: 'pending write',
      reason: 'desktop recovery test',
    },
  });
}

export async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return `http://127.0.0.1:${address.port}`;
}

export async function closeServer(server: Server): Promise<void> {
  if (!server.listening) return;
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

// Count a unique fixture color in the actual Electron canvas screenshot. A loaded
// PDF URL or an empty canvas alone cannot establish that PDF.js painted the page.
export function bluePixels(png: Buffer): { width: number; height: number; blue: number } {
  assert.ok(
    png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'Expected PNG screenshot',
  );
  let width = 0,
    height = 0,
    channels = 0;
  const parts: Buffer[] = [];
  for (let offset = 8; offset + 12 <= png.length;) {
    const size = png.readUInt32BE(offset),
      type = png.toString('ascii', offset + 4, offset + 8);
    assert.ok(offset + size + 12 <= png.length, 'Truncated PNG chunk');
    const data = png.subarray(offset + 8, offset + size + 8);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8, 'Expected 8-bit PNG');
      assert.ok(data[9] === 2 || data[9] === 6, 'Expected RGB/RGBA PNG');
      assert.equal(data[12], 0, 'Expected non-interlaced PNG');
      channels = data[9] === 2 ? 3 : 4;
    } else if (type === 'IDAT') parts.push(data);
    offset += size + 12;
  }
  assert.ok(
    width > 0 && height > 0 && width * height < 20_000_000 && channels > 0,
    'Invalid screenshot dimensions',
  );
  const stride = width * channels,
    raw = inflateSync(Buffer.concat(parts), { maxOutputLength: (stride + 1) * height });
  assert.equal(raw.length, (stride + 1) * height);
  let prior = Buffer.alloc(stride),
    blue = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)],
      row = Buffer.alloc(stride);
    assert.ok(filter !== undefined && filter <= 4, 'Unknown PNG filter');
    for (let x = 0; x < stride; x++) {
      const left = row[x - channels] ?? 0,
        up = prior[x] ?? 0,
        upperLeft = prior[x - channels] ?? 0;
      const p = left + up - upperLeft;
      const pa = Math.abs(p - left),
        pb = Math.abs(p - up),
        pc = Math.abs(p - upperLeft);
      const predictor =
        filter === 0
          ? 0
          : filter === 1
            ? left
            : filter === 2
              ? up
              : filter === 3
                ? Math.floor((left + up) / 2)
                : pa <= pb && pa <= pc
                  ? left
                  : pb <= pc
                    ? up
                    : upperLeft;
      row[x] = ((raw[y * (stride + 1) + 1 + x] ?? 0) + predictor) & 255;
    }
    for (let x = 0; x < stride; x += channels)
      if ((row[x] ?? 255) < 20 && (row[x + 1] ?? 255) < 20 && (row[x + 2] ?? 0) > 230) blue++;
    prior = row;
  }
  return { width, height, blue };
}
