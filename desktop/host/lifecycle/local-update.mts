/**
 * @file Linux 发行桌面的私有更新控制端。
 * @implementation 在私有 profile 中接受有界状态探测与安全退出预约；不接收路径或命令。
 * @updated 2026-11-29T18:00:00+08:00
 */
import { lstatSync, unlinkSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import {
  localUpdateRequest,
  localUpdateSocketName,
  type LocalUpdateReply,
} from '../../../shared/desktop/local-update.js';

export function bindLocalUpdate({
  profile,
  data,
  ready,
  browserBusy,
  reserve,
  quit,
}: {
  profile: string;
  data: string;
  ready(): boolean;
  browserBusy(): boolean;
  reserve(): Promise<boolean>;
  quit(): void;
}) {
  const path = join(profile, localUpdateSocketName);
  let identity: ReturnType<typeof lstatSync> | undefined;
  const peer = new Set<Socket>();
  let checking = false;
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    if (peer.size >= 8) {
      socket.destroy();
      return;
    }
    peer.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => peer.delete(socket));
    socket.setTimeout(4_000, () => socket.destroy());
    let payload = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      payload += chunk;
      if (payload.length > 16) socket.destroy();
    });
    socket.once('end', () => {
      const request = localUpdateRequest.safeParse(payload);
      if (!request.success) {
        socket.destroy();
        return;
      }
      const reply = (state: LocalUpdateReply['state'], done?: () => void) => {
        const value: LocalUpdateReply = {
          state,
          pid: process.pid,
          executable: process.execPath,
          data,
        };
        if (socket.destroyed) {
          done?.();
          return;
        }
        if (done) {
          const delivered = () => {
            socket.off('close', delivered);
            done();
          };
          socket.once('close', delivered);
          socket.end(JSON.stringify(value), delivered);
        } else socket.end(JSON.stringify(value));
      };
      if (!ready()) return reply('starting');
      if (request.data === 'status') return reply('ready');
      if (browserBusy()) return reply('browser-busy');
      if (checking) return reply('runtime-busy');
      checking = true;
      void reserve().then(
        (accepted) => {
          if (accepted) return reply('accepted', quit);
          checking = false;
          reply('runtime-busy');
        },
        () => {
          checking = false;
          reply('runtime-busy');
        },
      );
    });
  });
  const cleanup = () => {
    for (const socket of peer) socket.destroy();
    if (server.listening) server.close();
    try {
      const named = lstatSync(path, { throwIfNoEntry: false });
      if (identity && named?.ino === identity.ino && named.dev === identity.dev) unlinkSync(path);
    } catch {
      /* Electron is already quitting. */
    }
  };
  try {
    const folder = lstatSync(profile);
    if (!folder.isDirectory() || folder.uid !== process.getuid?.() || folder.mode & 0o077)
      throw new Error('The profile must be a private user directory.');
    const previous = lstatSync(path, { throwIfNoEntry: false });
    // Called only by the holder of the profile's Electron single-instance lock.
    if (previous) {
      if (!previous.isSocket() || previous.uid !== folder.uid)
        throw new Error('Invalid socket path.');
      unlinkSync(path);
    }
    // Node otherwise truncates overlong Unix addresses on some Linux releases.
    if (Buffer.byteLength(path) >= 108) throw new Error('The update socket path is too long.');
    server.on('error', () => {
      cleanup();
      console.warn('[local-update] Control socket unavailable.');
    });
    server.listen(path, () => {
      identity = lstatSync(path, { throwIfNoEntry: false });
    });
  } catch {
    console.warn('[local-update] Control socket unavailable.');
  }
  return cleanup;
}
