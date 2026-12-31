/**
 * @file 在 Linux x64 上读取已连接 Unix socket 的内核对端身份。
 * @implementation 用固定 getsockopt 签名及本地缓冲区读取 SO_PEERCRED，缺少 FFI、可信 fd 或相同用户即拒绝。
 * @updated 2027-01-01T02:43:18+08:00
 */
import type { Socket } from 'node:net';

function unavailable(): never {
  throw new Error('interop_peer_unavailable');
}

export function peerReader() {
  if (process.platform !== 'linux' || process.arch !== 'x64') unavailable();
  // node:ffi is experimental and not declared by the project's Node 24 typings.
  const ffi: unknown = process.getBuiltinModule('node:ffi');
  if (!ffi || typeof ffi !== 'object' || !('dlopen' in ffi) || typeof ffi.dlopen !== 'function')
    unavailable();
  const library: unknown = ffi.dlopen('libc.so.6', {
    getsockopt: { return: 'int32', arguments: ['int32', 'int32', 'int32', 'buffer', 'buffer'] },
  });
  if (
    !library ||
    typeof library !== 'object' ||
    !('functions' in library) ||
    !library.functions ||
    typeof library.functions !== 'object' ||
    !('getsockopt' in library.functions) ||
    typeof library.functions.getsockopt !== 'function' ||
    !(Symbol.dispose in library)
  )
    unavailable();
  const { getsockopt } = library.functions;
  const cleanup = library[Symbol.dispose];
  if (typeof cleanup !== 'function') unavailable();
  let closed = false;
  return {
    close() {
      if (!closed) {
        closed = true;
        cleanup.call(library);
      }
    },
    pid(socket: Socket) {
      if (closed || socket.destroyed) unavailable();
      // Keep Node's private handle access isolated until net exposes SO_PEERCRED.
      const handle: unknown = '_handle' in socket ? socket._handle : undefined;
      if (
        !handle ||
        typeof handle !== 'object' ||
        !('fd' in handle) ||
        typeof handle.fd !== 'number' ||
        !Number.isSafeInteger(handle.fd) ||
        handle.fd < 0
      )
        unavailable();
      const ucred = Buffer.alloc(12);
      const size = Buffer.alloc(4);
      size.writeUInt32LE(ucred.length);
      const SOL_SOCKET = 1;
      const SO_PEERCRED = 17;
      if (
        getsockopt(handle.fd, SOL_SOCKET, SO_PEERCRED, ucred, size) !== 0 ||
        size.readUInt32LE() !== ucred.length ||
        ucred.readUInt32LE(4) !== process.geteuid?.() ||
        ucred.readInt32LE() <= 0
      )
        unavailable();
      return ucred.readInt32LE();
    },
  };
}
