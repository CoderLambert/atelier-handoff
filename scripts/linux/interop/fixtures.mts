/**
 * @file 提供 Codex Linux 验收使用的本地 Responses 剧本。
 * @implementation 仅在回环使用固定剧本或从模拟请求读取任务标识，不依赖用户凭据。
 * @updated 2027-01-01T03:22:44+08:00
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';

type Step = { name: string; args: object; native?: boolean } | { text: string } | { hold: true };

export async function localResponses(next?: (request: string) => Step) {
  const requests: string[] = [];
  const steps: Step[] = [];
  const server = createServer((req, res) => {
    void (async () => {
      if (req.url !== '/v1/responses') {
        res.writeHead(404).end();
        return;
      }
      let body = '';
      req.setEncoding('utf8');
      for await (const part of req) body += part;
      const number = requests.push(body);
      const id = 'resp_' + number;
      const step = next?.(body) ?? steps.shift();
      if (!step) {
        res.writeHead(400).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const event = (type: string, data: object) =>
        res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n');
      event('response.created', { response: { id } });
      if ('hold' in step) return;
      if ('name' in step) {
        event('response.output_item.done', {
          item: {
            type: 'function_call',
            ...(!step.native && { namespace: 'mcp__atelier' }),
            name: step.name,
            call_id: 'call_' + number,
            arguments: JSON.stringify(step.args),
          },
        });
      } else {
        const item = { type: 'message', role: 'assistant', id: 'message_' + number };
        event('response.output_item.added', { item: { ...item, content: [] } });
        event('response.output_text.delta', {
          item_id: item.id,
          output_index: 0,
          content_index: 0,
          delta: step.text,
        });
        event('response.output_item.done', {
          item: { ...item, content: [{ type: 'output_text', text: step.text }] },
        });
      }
      event('response.completed', {
        response: { id, usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 } },
      });
      res.end();
    })().catch(() => res.destroy());
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address !== 'object') {
    server.close();
    throw new Error('loopback unavailable');
  }
  const config = [
    'model="gpt-5.4"',
    'model_provider="fixture"',
    '[model_providers.fixture]',
    'name="Fixture"',
    'base_url="http://127.0.0.1:' + address.port + '/v1"',
    'wire_api="responses"',
    'requires_openai_auth=false',
    'request_max_retries=0',
    'stream_max_retries=0',
    '',
  ].join('\n');
  return {
    steps,
    requests,
    config,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

// Restrict fault injection to a proxy under this test's own direct Codex child.
export function ownedBridge() {
  function children(pid: number) {
    const tasks = '/proc/' + pid + '/task/';
    return readdirSync(tasks).flatMap((tid) =>
      readFileSync(tasks + tid + '/children', 'utf8')
        .split(' ')
        .map(Number)
        .filter(Boolean),
    );
  }
  for (const engine of children(process.pid)) {
    if (
      !readFileSync('/proc/' + engine + '/cmdline', 'utf8')
        .split('\0')
        .includes('app-server')
    )
      continue;
    for (const proxy of children(engine)) {
      const args = readFileSync('/proc/' + proxy + '/cmdline', 'utf8').split('\0');
      if (
        args.some((arg) => arg.startsWith('atelier-mcp-' + process.pid + '-')) &&
        args.some((arg) => arg.endsWith('/interop-channel/proxy.ts'))
      )
        return {
          engine,
          proxy,
          closed: () => !existsSync('/proc/' + engine) && !existsSync('/proc/' + proxy),
        };
    }
  }
  throw new Error('No supervised proxy');
}
