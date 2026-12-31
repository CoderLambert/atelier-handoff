/**
 * @file 为受监督的引擎进程提供一次性 Linux 本地通道。
 * @implementation 公开抽象地址只用于寻址。用 SO_PEERCRED 锁定对端，再核验直接父进程、可执行文件和完整启动参数。
 * @updated 2027-01-01T02:44:51+08:00
 */
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, realpathSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { peerReader } from './peer.js';

function launch(address: string, entry?: string) {
  if (entry !== undefined && !isAbsolute(entry)) throw new Error('interop_invalid_entry');
  const dev = !entry && import.meta.url.endsWith('.ts');
  const url = dev ? new URL('./proxy.ts', import.meta.url) : new URL('./proxy.js', import.meta.url);
  const script = entry ?? fileURLToPath(url);
  const command = realpathSync(process.execPath);
  const args = [
    ...(dev ? ['--import', import.meta.resolve('tsx')] : []),
    realpathSync(script),
    address,
  ];
  return { command, args, env: {} };
}

function matches(pid: number, engine: ChildProcess, command: string, cmdline: Buffer) {
  if (!engine.pid || engine.exitCode !== null || engine.signalCode !== null) return false;
  const proc = '/proc/' + pid;
  const parent = /^PPid:\s+(\d+)$/mu.exec(readFileSync(proc + '/status', 'utf8'))?.[1];
  return (
    Number(parent) === engine.pid &&
    realpathSync(proc + '/exe') === command &&
    cmdline.equals(readFileSync(proc + '/cmdline'))
  );
}

export async function listenOnce(options: {
  engine: ChildProcess;
  proxyEntry?: string;
  scope: ResourceScope;
  accept: (socket: Socket) => Promise<void>;
}) {
  const { scope, engine } = options;
  if (!engine.pid || engine.exitCode !== null || engine.signalCode !== null || scope.isDisposed)
    throw new Error('interop_engine_inactive');
  const address = 'atelier-mcp-' + process.pid + '-' + randomUUID();
  const config = launch(address, options.proxyEntry);
  const cmdline = Buffer.from([config.command, ...config.args, ''].join('\0'));
  const peer = peerReader();
  scope.add(() => peer.close());
  const close = () => scope.dispose();
  engine.once('exit', close);
  scope.add(() => engine.off('exit', close));
  let claimed = false;
  let attempts = 0;
  const server = createServer({ pauseOnConnect: true }, (socket) => {
    socket.once('error', () => socket.destroy());
    if (++attempts > 32) {
      socket.destroy();
      close();
      return;
    }
    try {
      if (
        claimed ||
        scope.isDisposed ||
        !matches(peer.pid(socket), engine, config.command, cmdline)
      ) {
        socket.destroy();
        return;
      }
    } catch {
      socket.destroy();
      return;
    }
    claimed = true;
    server.close();
    peer.close();
    socket.once('close', close);
    socket.once('end', close);
    scope.add(() => socket.destroy());
    void options.accept(socket).then(() => socket.resume(), close);
  });
  const startup = new AbortController();
  server.once('error', close);
  scope.add(() => {
    startup.abort();
    if (server.listening) server.close();
  });
  server.listen('\0' + address);
  // Closing before the listening event can suppress it entirely.
  await once(server, 'listening', { signal: startup.signal });
  if (scope.isDisposed) throw new Error('interop_closed');
  return config;
}
