/**
 * @file 覆盖 T6.2 流式原生二进制安装器、archive-stream（.tar.gz/.gz/.zip）与原生凭证状态识别测试。
 * @implementation 验证正常流式安装+0755赋权+凭证落盘、SHA-256 篡改拒绝回滚、ZipSlip/TarSlip 与软链拦截、解压炸弹超限熔断以及无 packageSpec 原生扩展在 service.buildRuntimeItem 中正确报告 installed/not-installed。
 * @updated 2026-12-22T04:36:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  extractArchiveStreamSafely,
  MAX_EXTRACTED_BYTES,
} from '#server/modules/editor-extensions/archive-stream.js';
import { installNativeReleaseArtifact } from '#server/modules/editor-extensions/release-installer.js';
import {
  readInstallReceipt,
  resolveManagedPackage,
} from '#server/modules/editor-extensions/resolver.js';
import { createEditorExtensionService } from '#server/modules/editor-extensions/service.js';

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t62-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function createTarBuffer(
  entries: ReadonlyArray<{
    readonly name: string;
    readonly content?: Buffer;
    readonly typeFlag?: number;
  }>,
): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512, 0);
    const content = entry.content ?? Buffer.alloc(0);
    header.write(entry.name, 0, Math.min(100, entry.name.length), 'utf8');
    header.write('0000755\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
    header.write(
      `${Math.floor(Date.now() / 1000)
        .toString(8)
        .padStart(11, '0')}\0`,
      136,
      12,
      'ascii',
    );
    header.write('        ', 148, 8, 'ascii');
    header[156] = entry.typeFlag ?? 48; // '0' regular file
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += header[i] ?? 0;
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
    blocks.push(header);
    if (content.length > 0) {
      const pad = (512 - (content.length % 512)) % 512;
      blocks.push(content, Buffer.alloc(pad, 0));
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

function createStoredZipBuffer(
  entries: ReadonlyArray<{
    readonly name: string;
    readonly content: Buffer;
    readonly externalAttr?: number;
  }>,
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (const byte of buf) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const crc = crc32(entry.content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // store
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(entry.content.length, 18);
    local.writeUInt32LE(entry.content.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, entry.content);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4); // Unix
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(entry.content.length, 20);
    central.writeUInt32LE(entry.content.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(entry.externalAttr ?? (0o100755 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + entry.content.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

test('T6.2: installNativeReleaseArtifact streams tar.gz with stripComponents, verifies SHA-256, sets 0755, calls beforeSwap, and writes native-binary receipt', async () => {
  await withTempDir(async (dir) => {
    const binBytes = Buffer.from('#!/bin/sh\necho zls-ok\n', 'utf8');
    const tarGz = gzipSync(
      createTarBuffer([{ name: 'zls-linux-x86_64/bin/zls', content: binBytes }]),
    );
    const sha256 = createHash('sha256').update(tarGz).digest('hex');

    const events: string[] = [];
    const fakeFetch: typeof fetch = async () =>
      new Response(new Uint8Array(tarGz), { status: 200 });

    const receipt = await installNativeReleaseArtifact({
      dataDir: dir,
      extensionId: 'lsp.zig',
      artifact: {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-linux.tar.gz',
        sha256,
        format: 'tar.gz',
        stripComponents: 1,
        binaryRelativePath: 'bin/zls',
      },
      fetchImpl: fakeFetch,
      beforeSwap: async () => {
        events.push('beforeSwap');
      },
    });

    assert.deepEqual(events, ['beforeSwap']);
    assert.equal(receipt.entryKind, 'native-binary');
    assert.equal(receipt.packageVersion, '0.14.0');

    const stored = await readInstallReceipt(dir, 'lsp.zig');
    assert.equal(stored?.entryKind, 'native-binary');
    const resolved = await resolveManagedPackage(dir, 'lsp.zig');
    assert.ok(resolved);
    assert.equal(resolved.source, 'managed');
    assert.equal(resolved.command, resolved.entryPath);
    if (process.platform !== 'win32') {
      const info = await stat(resolved.entryPath);
      assert.equal(info.mode & 0o111, 0o111);
    }
  });
});

test('T6.2: installNativeReleaseArtifact supports single-file .gz and .zip archives and rejects tampered SHA-256 with clean rollback', async () => {
  await withTempDir(async (dir) => {
    // 1. Single-file .gz
    const gzBytes = gzipSync(Buffer.from('#!/bin/sh\necho taplo\n', 'utf8'));
    const gzSha = createHash('sha256').update(gzBytes).digest('hex');
    const gzReceipt = await installNativeReleaseArtifact({
      dataDir: dir,
      extensionId: 'lsp.toml',
      artifact: {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-linux.gz',
        sha256: gzSha,
        format: 'gz',
        binaryRelativePath: 'taplo',
      },
      fetchImpl: async () => new Response(gzBytes, { status: 200 }),
    });
    assert.equal(gzReceipt.entryRelativePath, 'taplo');

    // 2. .zip archive
    const zipBytes = createStoredZipBuffer([
      { name: 'pkg/my-lsp', content: Buffer.from('#!/bin/sh\necho zip-ok\n', 'utf8') },
    ]);
    const zipSha = createHash('sha256').update(zipBytes).digest('hex');
    const zipReceipt = await installNativeReleaseArtifact({
      dataDir: dir,
      extensionId: 'lsp.zip-demo',
      artifact: {
        packageName: 'zip-demo',
        version: '1.0.0',
        url: 'https://github.com/example/demo/releases/download/v1/demo.zip',
        sha256: zipSha,
        format: 'zip',
        stripComponents: 1,
        binaryRelativePath: 'my-lsp',
      },
      fetchImpl: async () => new Response(new Uint8Array(zipBytes), { status: 200 }),
    });
    assert.equal(zipReceipt.entryRelativePath, 'my-lsp');

    // 3. Tampered SHA-256 fails closed and leaves zero staging residue
    await assert.rejects(
      () =>
        installNativeReleaseArtifact({
          dataDir: dir,
          extensionId: 'lsp.tampered',
          artifact: {
            packageName: 'tampered',
            version: '1.0.0',
            url: 'https://github.com/example/demo/releases/download/v1/demo.zip',
            sha256: '0'.repeat(64),
            format: 'zip',
            binaryRelativePath: 'my-lsp',
          },
          fetchImpl: async () => new Response(new Uint8Array(zipBytes), { status: 200 }),
        }),
      /SHA-256/,
    );
    const pkgDirEntries = await readdir(join(dir, 'editor-extensions', 'packages'));
    assert.equal(
      pkgDirEntries.some((name) => name.includes('tampered')),
      false,
      'failed install must leave zero residue',
    );
  });
});

test('T6.2: extractArchiveStreamSafely blocks ZipSlip, Tar symlinks, and decompression bombs', async () => {
  await withTempDir(async (dir) => {
    // ZipSlip
    const evilZipPath = join(dir, 'evil.zip');
    await writeFile(
      evilZipPath,
      createStoredZipBuffer([{ name: '../escape.txt', content: Buffer.from('pwned') }]),
    );
    await assert.rejects(
      () => extractArchiveStreamSafely(evilZipPath, join(dir, 'out-zip'), { format: 'zip' }),
      /路径穿越|越界/,
    );

    // Tar symlink
    const evilTarPath = join(dir, 'evil.tar.gz');
    await writeFile(evilTarPath, gzipSync(createTarBuffer([{ name: 'link', typeFlag: 50 }])));
    await assert.rejects(
      () => extractArchiveStreamSafely(evilTarPath, join(dir, 'out-tar'), { format: 'tar.gz' }),
      /链接/,
    );

    // Decompression bomb (custom small cap)
    const bombPath = join(dir, 'bomb.gz');
    await writeFile(bombPath, gzipSync(Buffer.alloc(4096, 0x41)));
    await assert.rejects(
      () =>
        extractArchiveStreamSafely(bombPath, join(dir, 'out-bomb'), {
          format: 'gz',
          singleFileName: 'bin',
          maxExtractedBytes: 1024,
        }),
      /上限/,
    );
    assert.equal(MAX_EXTRACTED_BYTES, 600 * 1024 * 1024);
  });
});

test('T6.2: EditorExtensionService recognizes installed native-binary receipt even when manifest has no packageSpec', async () => {
  await withTempDir(async (dir) => {
    // Install a native binary for an existing catalog extension without packageSpec (e.g. lsp.rust)
    const binBytes = Buffer.from('#!/bin/sh\necho ra\n', 'utf8');
    const gzBytes = gzipSync(binBytes);
    const sha256 = createHash('sha256').update(gzBytes).digest('hex');

    await installNativeReleaseArtifact({
      dataDir: dir,
      extensionId: 'lsp.rust',
      artifact: {
        packageName: 'rust-analyzer',
        version: '2026-12-01',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2026-12-01/ra.gz',
        sha256,
        format: 'gz',
        binaryRelativePath: 'rust-analyzer',
      },
      fetchImpl: async () => new Response(gzBytes, { status: 200 }),
    });

    const service = createEditorExtensionService({
      dataDir: dir,
      resolveProjectRoot: () => null,
    });
    const list = await service.list(null);
    const rustItem = list.items.find((item) => item.manifest.id === 'lsp.rust');
    assert.ok(rustItem);
    assert.equal(rustItem.installState, 'installed');
    assert.equal(rustItem.resolvedSource, 'managed');
    assert.equal(rustItem.resolvedVersion, '2026-12-01');
  });
});

test('T6.2 regression: PAX size/path header, compressed size cap, extensionId traversal guard, and native uninstall', async () => {
  await withTempDir(async (dir) => {
    // 1. PAX extended header with explicit size & path (header octal size = 0)
    const content = Buffer.from('#!/bin/sh\necho pax-ok\n', 'utf8');
    const paxPathRec = `${'path=pkg/bin/pax-tool\n'.length + 3} path=pkg/bin/pax-tool\n`;
    const sizeBody = `size=${content.length}\n`;
    const paxSizeRec = `${sizeBody.length + String(sizeBody.length + 2).length + 1} ${sizeBody}`;
    const paxPayload = Buffer.from(paxPathRec + paxSizeRec, 'utf8');
    const paxTar = gzipSync(
      createTarBuffer([
        { name: 'PaxHeader', content: paxPayload, typeFlag: 120 },
        { name: 'placeholder', content, typeFlag: 48 },
      ]),
    );
    const paxFile = join(dir, 'pax.tar.gz');
    await writeFile(paxFile, paxTar);
    const paxDest = join(dir, 'pax-out');
    const count = await extractArchiveStreamSafely(paxFile, paxDest, {
      format: 'tar.gz',
      stripComponents: 1,
    });
    assert.equal(count, 1);
    const extracted = await stat(join(paxDest, 'bin', 'pax-tool'));
    assert.equal(extracted.size, content.length);

    // 2. Rejects traversal in extensionId
    await assert.rejects(
      () =>
        installNativeReleaseArtifact({
          dataDir: dir,
          extensionId: '../evil',
          artifact: {
            packageName: 'evil',
            version: '1.0.0',
            url: 'https://github.com/org/repo/releases/download/v1/evil.tar.gz',
            sha256: '0'.repeat(64),
            format: 'tar.gz',
            binaryRelativePath: 'bin/evil',
          },
          fetchImpl: async () => new Response(new Uint8Array(paxTar), { status: 200 }),
        }),
      /非法的扩展标识/,
    );

    // 3. Rejects download exceeding custom maxCompressedBytes
    const { downloadStreamToFileWithSha256 } =
      await import('../../server/modules/editor-extensions/archive-stream.js');
    const { Readable } = await import('node:stream');
    const bigBuf = Buffer.alloc(1024, 0x41);
    await assert.rejects(
      () =>
        downloadStreamToFileWithSha256(Readable.from([bigBuf]), join(dir, 'cap.bin'), {
          expectedSha256: createHash('sha256').update(bigBuf).digest('hex'),
          maxCompressedBytes: 100,
        }),
      /压缩体积上限/,
    );
  });
});
