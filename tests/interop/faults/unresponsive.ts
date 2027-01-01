/**
 * @file 模拟无法协商版本和拒绝正常退出的独立引擎。
 * @implementation 在测试专用 HOME 记录进程和终止信号，只应答旧版握手或保持静默，不加载真实账号配置。
 * @updated 2027-01-01T09:58:22+08:00
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const home = process.env.HOME;
assert.ok(home && (process.env.CODEX_HOME || process.env.COPILOT_HOME));
const acp = process.argv.includes('--acp');
const silent = process.argv[1]?.endsWith('silent.ts');
process.on('SIGTERM', () => writeFileSync(join(home, 'term'), 'received'));
// Keep the fixture alive after EOF but bound its lifetime even if supervision regresses.
setTimeout(() => process.exit(1), 10000);
for await (const line of createInterface({ input: process.stdin })) {
  const request: unknown = JSON.parse(line);
  assert.ok(request && typeof request === 'object' && 'method' in request && 'id' in request);
  assert.equal(request.method, 'initialize');
  writeFileSync(join(home, 'pid'), String(process.pid));
  if (silent) continue;
  const result = acp
    ? {
        protocolVersion: 1,
        agentInfo: { name: 'Copilot', version: '1.0.128' },
        agentCapabilities: {},
        _meta: { 'github.com/copilot': { approveReadOnlyShellCommands: false } },
      }
    : { userAgent: 'atelier/0.179.0' };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\n');
}
