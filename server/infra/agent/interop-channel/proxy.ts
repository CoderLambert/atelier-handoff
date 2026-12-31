/**
 * @file 提供无工具权限的单连接 stdio 代理进程。
 * @implementation 先验证运行时 PID，再按 Node 流背压透传 MCP stdio 字节。任一端结束即退出，不重试、不记录输入。
 * @updated 2027-01-01T02:43:18+08:00
 */
import { connect } from 'node:net';
import { peerReader } from './peer.js';

function proxy() {
  const address = process.argv[2];
  const expected = address?.match(/^atelier-mcp-([1-9]\d*)-[a-f\d-]{36}$/u);
  if (!address || !expected) throw new Error('invalid_address');
  const socket = connect('\0' + address);
  const stop = () => {
    process.stdin.unpipe(socket);
    process.stdin.destroy();
    socket.destroy();
    process.stdout.destroy();
  };
  for (const stream of [process.stdin, process.stdout, socket]) {
    stream.once('error', stop);
    stream.once('close', stop);
  }
  socket.once('end', stop);
  process.stdin.once('end', stop);
  socket.once('connect', () => {
    try {
      const peer = peerReader();
      try {
        if (peer.pid(socket) !== Number(expected[1])) return stop();
      } finally {
        peer.close();
      }
      // The SDK terminates this very same byte stream on the trusted side.
      process.stdin.pipe(socket).pipe(process.stdout);
    } catch {
      stop();
    }
  });
}
try {
  proxy();
} catch {
  process.exitCode = 1;
}
