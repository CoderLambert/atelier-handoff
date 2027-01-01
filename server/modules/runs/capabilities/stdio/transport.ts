/**
 * @file 在 MCP SDK 处理请求前限制连接输入和在途请求，在发送时限制排队字节数。
 * @implementation 拒绝重复活跃 ID，保留请求 ID 类型并将取消同步传入原派发器。协议错误不回显原始字段。
 * @updated 2027-01-01T02:43:18+08:00
 */
import type { Socket } from 'node:net';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CancelledNotificationSchema,
  type JSONRPCMessage,
  type RequestId,
} from '@modelcontextprotocol/sdk/types.js';

const maxFrame = 256 * 1024;
const maxQueued = 1024 * 1024;

export class SessionTransport extends StdioServerTransport {
  private readonly pending = new Set<RequestId>();
  private received = 0;
  private initialized = false;
  constructor(
    private readonly socket: Socket,
    private readonly cancel: (requestId: RequestId) => void,
  ) {
    super(socket, socket, { maxBufferSize: maxFrame });
  }
  accepts(id: RequestId) {
    return !this.socket.destroyed && this.pending.has(id);
  }
  override async start() {
    const receive = this.onmessage;
    this.onmessage = (message) => {
      if (this.socket.destroyed) return;
      if (++this.received > 4096 || !('method' in message)) return this.socket.destroy();
      if ('id' in message) {
        if (
          this.pending.size >= 16 ||
          this.pending.has(message.id) ||
          (typeof message.id === 'string' && (message.id.length === 0 || message.id.length > 256))
        )
          return this.socket.destroy();
        // z.record drops an own __proto__ key. Reject before the SDK normalizes the argument object.
        if (message.method === 'tools/call') {
          const args = message.params?.arguments;
          if (args && typeof args === 'object' && Object.hasOwn(args, '__proto__'))
            return this.socket.destroy();
        }
        if (message.method === 'initialize') {
          if (this.initialized) return this.socket.destroy();
          this.initialized = true;
        }
        this.pending.add(message.id);
      } else if (message.method === 'notifications/cancelled') {
        const { params } = CancelledNotificationSchema.parse(message);
        // SDK 1.32.2 ignores numeric ID zero. Cancel at the dispatch boundary as well.
        if (params.requestId !== undefined && this.pending.delete(params.requestId))
          this.cancel(params.requestId);
      }
      receive?.(message);
    };
    await super.start();
  }
  override async send(message: JSONRPCMessage) {
    if ('id' in message && message.id !== undefined) this.pending.delete(message.id);
    const frame =
      'error' in message
        ? { ...message, error: { code: message.error.code, message: 'MCP request rejected' } }
        : message;
    if (this.socket.destroyed) return;
    if (Buffer.byteLength(JSON.stringify(frame)) + this.socket.writableLength > maxQueued) {
      this.socket.destroy();
      return;
    }
    await super.send(frame);
  }
}
