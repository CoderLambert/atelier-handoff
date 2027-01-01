/**
 * @file 从本地 JSON 执行固定 Gemini 任务，输出逐组结果。
 * @implementation 仅使用显式指定的本机 Atelier 端口或受信任 MCP 启动器，按批次关闭连接。
 * @updated 2027-01-01T23:48:20+08:00
 */
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { AppError } from '#shared/errors.js';
import { z } from 'zod';
import {
  GeminiClient,
  builtinGeminiTransport,
  mcpGeminiTransport,
  GeminiWorkflowScheduler,
} from '#server/modules/cloud-sessions/index.js';

const { values } = parseArgs({
  options: {
    port: { type: 'string' },
    project: { type: 'string' },
    launcher: { type: 'string' },
    file: { type: 'string' },
    parallel: { type: 'string' },
    help: { type: 'boolean' },
  },
});
if (values.help) {
  console.log(
    'tsx scripts/gemini/run.mts --file tasks.json (--port PORT --project ID | --launcher /absolute/path) [--parallel 1-2]',
  );
  process.exit(0);
}
const parallel = z.coerce
  .number()
  .int()
  .min(1)
  .max(2)
  .parse(values.parallel ?? 1);
const tasks = z
  .array(z.array(z.string().trim().min(1).max(32000)).min(1).max(32))
  .min(1)
  .max(100)
  .parse(JSON.parse(await readFile(z.string().min(1).parse(values.file), 'utf8')));
if (tasks.flat().length > 256) throw Error('Too many turns');
const controller = new AbortController();
const abort = () => controller.abort();
process.once('SIGINT', abort);
process.once('SIGTERM', abort);
const mcp = new Client({ name: 'atelier-fixed-workflow', version: '1' });
async function connect() {
  if (values.launcher !== undefined) {
    if (!isAbsolute(values.launcher) || values.project !== undefined || values.port !== undefined)
      throw Error('Specify only an absolute MCP launcher');
    await mcp.connect(new StdioClientTransport({ command: values.launcher }));
    return mcpGeminiTransport(async (name, args, signal) => {
      const result = await mcp.callTool({ name, arguments: args }, undefined, { signal });
      if (result.isError) throw new Error('MCP request failed');
      const items = z
        .array(z.object({ type: z.literal('text'), text: z.string() }))
        .length(1)
        .parse(result.content);
      return items[0]?.text;
    });
  }
  const id = z.string().trim().min(1).parse(values.project);
  const port = z.coerce.number().int().min(1).max(65535).parse(values.port);
  const origin = 'http://127.0.0.1:' + port;
  const init = await fetch(origin + '/api/bootstrap', {
    redirect: 'error',
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
  });
  if (!init.ok) throw Error('Atelier bootstrap failed');
  const { csrfToken } = z.object({ csrfToken: z.string().min(1) }).parse(await init.json());
  return builtinGeminiTransport(id, async (path, body, signal) => {
    const timeout = AbortSignal.timeout(30000);
    const res = await fetch(origin + path, {
      method: 'POST',
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { 'Content-Type': 'application/json', 'X-Atelier-Token': csrfToken },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error('Atelier HTTP ' + res.status);
    return res.json();
  });
}
try {
  const scheduler = new GeminiWorkflowScheduler(new GeminiClient(await connect()));
  const results = await scheduler.runBatch(tasks, {
    concurrency: parallel,
    staggerMs: parallel > 1 ? 12000 : 0,
    signal: controller.signal,
  });
  const output = results.map((r) =>
    r.status === 'fulfilled'
      ? { ok: true, replies: r.value }
      : r.reason instanceof AppError
        ? {
            ok: false,
            error: r.reason.code,
            ...(r.reason.code === 'GEMINI_TURN_INCOMPLETE' ? r.reason.details : {}),
          }
        : { ok: false, error: r.reason instanceof Error ? r.reason.name : 'Failed' },
  );
  console.log(JSON.stringify(output));
  if (results.some((r) => r.status === 'rejected')) process.exitCode = 1;
} finally {
  process.off('SIGINT', abort);
  process.off('SIGTERM', abort);
  await mcp.close();
}
