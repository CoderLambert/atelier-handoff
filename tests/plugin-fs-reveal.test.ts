/**
 * @file 验证跨平台文件管理器定位命令构造、reveal 安全路径限制与宿主原生二进制安全 fs.copy。
 * @implementation 覆盖 macOS/Windows/Linux 命令构造、路径穿越/敏感文件/node_modules 拦截，以及二进制文件逐字节无损复制、目标冲突、目录自拷贝与符号链接拒绝。
 * @updated 2026-12-22T20:45:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildFileManagerRevealCommand,
  createPluginHostFsAdapter,
} from '#server/runtime/plugin-host-services.js';

test('buildFileManagerRevealCommand builds platform-specific file and folder reveal commands', () => {
  assert.deepEqual(buildFileManagerRevealCommand('darwin', '/repo/src/app.ts', false), {
    command: 'open',
    args: ['-R', '/repo/src/app.ts'],
  });
  assert.deepEqual(buildFileManagerRevealCommand('darwin', '/repo/src', true), {
    command: 'open',
    args: ['/repo/src'],
  });

  assert.deepEqual(buildFileManagerRevealCommand('win32', 'C:\\repo\\src\\app.ts', false), {
    command: 'explorer.exe',
    args: ['/select,C:\\repo\\src\\app.ts'],
  });
  assert.deepEqual(buildFileManagerRevealCommand('win32', 'C:\\repo\\src', true), {
    command: 'explorer.exe',
    args: ['C:\\repo\\src'],
  });

  assert.deepEqual(buildFileManagerRevealCommand('linux', '/repo/src/app.ts', false), {
    command: 'xdg-open',
    args: ['/repo/src'],
  });
  assert.deepEqual(buildFileManagerRevealCommand('linux', '/repo/src', true), {
    command: 'xdg-open',
    args: ['/repo/src'],
  });
});

test('createPluginHostFsAdapter.reveal rejects traversal, sensitive files, and node_modules', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fs-reveal-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fs-data-'));
  try {
    await writeFile(join(root, '.env'), 'SECRET=1\n');
    await mkdir(join(root, 'node_modules/pkg'), { recursive: true });
    await writeFile(join(root, 'node_modules/pkg/index.js'), 'export {};\n');

    const fsPort = createPluginHostFsAdapter({
      dataDir,
      projects: {
        getProject: (id) =>
          id === 'p1'
            ? {
                id: 'p1',
                name: 'demo',
                path: root,
                branch: 'main',
                available: true,
                createdAt: new Date().toISOString(),
              }
            : undefined,
      },
    });

    assert.ok(fsPort.reveal);
    const reveal = fsPort.reveal;
    await assert.rejects(() => reveal('p1', '../outside.txt'), { code: 'PATH_DENIED' });
    await assert.rejects(() => reveal('p1', '.env'), { code: 'PATH_DENIED' });
    await assert.rejects(() => reveal('p1', 'node_modules/pkg/index.js'), { code: 'PATH_DENIED' });
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('createPluginHostFsAdapter.copy preserves binary bytes and enforces conflict/cycle/symlink guards', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-fs-copy-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-fs-copy-data-'));
  try {
    const binaryPayload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xfe, 0x01, 0x80]);
    await writeFile(join(root, 'logo.png'), binaryPayload);
    await mkdir(join(root, 'dir/sub'), { recursive: true });
    await writeFile(join(root, 'dir/sub/data.bin'), binaryPayload);
    await mkdir(join(root, 'symdir'), { recursive: true });
    await symlink(join(root, 'logo.png'), join(root, 'symdir/link.png'));

    const fsPort = createPluginHostFsAdapter({
      dataDir,
      projects: {
        getProject: (id) =>
          id === 'p1'
            ? {
                id: 'p1',
                name: 'demo',
                path: root,
                branch: 'main',
                available: true,
                createdAt: new Date().toISOString(),
              }
            : undefined,
      },
    });

    assert.ok(fsPort.copy);
    const copy = fsPort.copy;
    // Binary file copy preserves exact bytes
    const fileRes = await copy('plugin.test', 'p1', 'logo.png', 'logo copy.png');
    assert.deepEqual(fileRes, { kind: 'file', copiedCount: 1 });
    assert.deepEqual(await readFile(join(root, 'logo copy.png')), binaryPayload);

    // Target conflict rejected
    await assert.rejects(() => copy('plugin.test', 'p1', 'logo.png', 'logo copy.png'), {
      code: 'ALREADY_EXISTS',
    });

    // Recursive directory copy preserves binary children
    const dirRes = await copy('plugin.test', 'p1', 'dir', 'dir-copy');
    assert.deepEqual(dirRes, { kind: 'directory', copiedCount: 1 });
    assert.deepEqual(await readFile(join(root, 'dir-copy/sub/data.bin')), binaryPayload);

    // Copy directory into itself rejected
    await assert.rejects(() => copy('plugin.test', 'p1', 'dir', 'dir/nested'), {
      code: 'INVALID_INPUT',
    });

    // Directory containing symlink rejected atomically without creating target
    await assert.rejects(() => copy('plugin.test', 'p1', 'symdir', 'symdir-copy'), {
      code: 'PATH_DENIED',
    });
    await assert.rejects(() => readFile(join(root, 'symdir-copy/link.png')));
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});
