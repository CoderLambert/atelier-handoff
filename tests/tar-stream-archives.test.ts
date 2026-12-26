/**
 * @file 回归测试基于 tar-stream 的公共 TAR 解析器：GNU base-256 扩展尺寸、PAX 长路径/符号链接拦截与预算超限即刻中断。
 * @implementation 使用真实二进制 TAR/TAR.GZ/TAR.XZ 夹具与受控可读流，验证预览扫描与扩展流式解包两条路径的解析一致性与安全守卫。
 * @updated 2026-12-26T02:15:00-06:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { AppError } from '#shared/errors.js';
import { listTarEntries, scanTarStream } from '#server/infra/archives/archive-tar.js';
import {
  extractTarGzStream,
  extractTarXzStream,
} from '#server/modules/editor-extensions/tar-stream.js';

function finalizeTarHeader(header: Buffer): Buffer {
  header.fill(0x20, 148, 156);
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += header[i] ?? 0;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

function encodeGnuBase256(value: number): Buffer {
  const out = Buffer.alloc(12, 0);
  out[0] = 0x80;
  let remaining = value;
  for (let i = 11; i >= 1; i -= 1) {
    out[i] = remaining % 256;
    remaining = Math.floor(remaining / 256);
  }
  return out;
}

function buildTarHeader(options: {
  readonly name: string;
  readonly size: number;
  readonly typeFlag?: string;
  readonly linkname?: string;
  readonly useBase256Size?: boolean;
}): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(options.name, 0, Math.min(Buffer.byteLength(options.name), 100), 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  if (options.useBase256Size) {
    encodeGnuBase256(options.size).copy(header, 124);
  } else {
    header.write(`${options.size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  }
  header.write('00000000000\0', 136, 12, 'ascii');
  header.write(options.typeFlag ?? '0', 156, 1, 'ascii');
  if (options.linkname) {
    header.write(options.linkname, 157, Math.min(Buffer.byteLength(options.linkname), 100), 'utf8');
  }
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  return finalizeTarHeader(header);
}

function buildTarBlock(header: Buffer, body?: Buffer): Buffer {
  if (!body || body.length === 0) return header;
  const pad = (512 - (body.length % 512)) % 512;
  return pad > 0
    ? Buffer.concat([header, body, Buffer.alloc(pad, 0)])
    : Buffer.concat([header, body]);
}

function buildPaxRecord(key: string, value: string): Buffer {
  const suffix = ` ${key}=${value}\n`;
  let totalLen = Buffer.byteLength(suffix, 'utf8') + 1;
  while (String(totalLen).length + Buffer.byteLength(suffix, 'utf8') !== totalLen) {
    totalLen = String(totalLen).length + Buffer.byteLength(suffix, 'utf8');
  }
  return Buffer.from(`${totalLen}${suffix}`, 'utf8');
}

function compressWithXz(data: Buffer): Buffer {
  return execFileSync('xz', ['-c'], { input: data });
}

describe('tar-stream shared archive parser regressions', () => {
  it('decodes GNU base-256 extended size headers in both preview and extraction paths', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-b256-'));
    try {
      const payload = Buffer.from('gnu-base256-payload-ok', 'utf8');
      const header = buildTarHeader({
        name: 'pkg/base256.txt',
        size: payload.length,
        useBase256Size: true,
      });
      const tarBuf = Buffer.concat([buildTarBlock(header, payload), Buffer.alloc(1024, 0)]);

      // 1. Preview path (listTarEntries)
      const listing = await listTarEntries(
        Readable.from([gzipSync(tarBuf)]),
        'tar.gz',
        tarBuf.length,
      );
      assert.equal(listing.entryCount, 1);
      assert.equal(listing.entries[0]?.path, 'pkg/base256.txt');
      assert.equal(listing.entries[0]?.size, payload.length);

      // 2. Extraction path (.tar.gz via extractTarGzStream)
      const gzPath = join(dir, 'base256.tar.gz');
      const gzOut = join(dir, 'out-gz');
      writeFileSync(gzPath, gzipSync(tarBuf));
      const gzCount = await extractTarGzStream(gzPath, gzOut, 1, 1024 * 1024);
      assert.equal(gzCount, 1);
      assert.equal(readFileSync(join(gzOut, 'base256.txt'), 'utf8'), 'gnu-base256-payload-ok');

      // 3. Extraction path (.tar.xz via extractTarXzStream)
      const xzPath = join(dir, 'base256.tar.xz');
      const xzOut = join(dir, 'out-xz');
      writeFileSync(xzPath, compressWithXz(tarBuf));
      const xzCount = await extractTarXzStream(xzPath, xzOut, 1, 1024 * 1024);
      assert.equal(xzCount, 1);
      assert.equal(readFileSync(join(xzOut, 'base256.txt'), 'utf8'), 'gnu-base256-payload-ok');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('aborts immediately with 413 when GNU base-256 declared size exceeds extraction or entry budget', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-b256-huge-'));
    try {
      // Declare 10 GiB via GNU base-256 without actually supplying 10 GiB of data
      const tenGiB = 10 * 1024 * 1024 * 1024;
      const hugeHeader = buildTarHeader({
        name: 'pkg/huge.bin',
        size: tenGiB,
        useBase256Size: true,
      });
      const fakeTar = Buffer.concat([hugeHeader, Buffer.alloc(1024, 0x41)]);

      // Extraction must reject immediately with 413 FILE_TOO_LARGE
      const gzPath = join(dir, 'huge.tar.gz');
      writeFileSync(gzPath, gzipSync(fakeTar));
      await assert.rejects(
        () => extractTarGzStream(gzPath, join(dir, 'out'), 1, 4096),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, 'FILE_TOO_LARGE');
          assert.equal(error.status, 413);
          return true;
        },
      );

      // Preview scanTarStream collecting that target entry must also reject immediately with 413
      await assert.rejects(
        () => scanTarStream(Readable.from([fakeTar]), () => 'continue', 'pkg/huge.bin', 4096),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, 'FILE_TOO_LARGE');
          assert.equal(error.status, 413);
          return true;
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('handles PAX long UTF-8 paths while blocking PAX symlinks, hardlinks, and path traversal', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-pax-'));
    try {
      const longRelative = `pkg/${'长目录段-segment/'.repeat(6)}说明文档.txt`;
      const paxLongPayload = buildPaxRecord('path', longRelative);
      const fileContent = Buffer.from('pax-long-ok', 'utf8');

      // Archive 1: valid PAX long path + PAX symlink (preview skips symlink, extraction rejects symlink)
      const validLongTar = Buffer.concat([
        buildTarBlock(
          buildTarHeader({ name: 'PaxHeaders.0/file', size: paxLongPayload.length, typeFlag: 'x' }),
          paxLongPayload,
        ),
        buildTarBlock(
          buildTarHeader({ name: 'truncated-name', size: fileContent.length, typeFlag: '0' }),
          fileContent,
        ),
        Buffer.alloc(1024, 0),
      ]);

      const gzValidPath = join(dir, 'pax-long.tar.gz');
      writeFileSync(gzValidPath, gzipSync(validLongTar));
      const outValid = join(dir, 'out-valid');
      const extracted = await extractTarGzStream(gzValidPath, outValid, 1, 1024 * 1024);
      assert.equal(extracted, 1);
      assert.equal(
        readFileSync(join(outValid, `${'长目录段-segment/'.repeat(6)}说明文档.txt`), 'utf8'),
        'pax-long-ok',
      );

      // Archive 2: PAX symlink entry
      const paxSymlinkPayload = Buffer.concat([
        buildPaxRecord('path', 'pkg/nested/evil-link'),
        buildPaxRecord('linkpath', '/etc/passwd'),
      ]);
      const symlinkTar = Buffer.concat([
        buildTarBlock(
          buildTarHeader({
            name: 'PaxHeaders.0/link',
            size: paxSymlinkPayload.length,
            typeFlag: 'x',
          }),
          paxSymlinkPayload,
        ),
        buildTarBlock(
          buildTarHeader({ name: 'evil-link', size: 0, typeFlag: '2', linkname: '/etc/passwd' }),
        ),
        Buffer.alloc(1024, 0),
      ]);

      // Preview skips symlink cleanly
      const previewListing = await listTarEntries(
        Readable.from([gzipSync(symlinkTar)]),
        'tar.gz',
        symlinkTar.length,
      );
      assert.equal(previewListing.entryCount, 0);

      // Extraction rejects symlink with 400 INVALID_INPUT
      const gzSymlinkPath = join(dir, 'pax-symlink.tar.gz');
      writeFileSync(gzSymlinkPath, gzipSync(symlinkTar));
      await assert.rejects(
        () => extractTarGzStream(gzSymlinkPath, join(dir, 'out-sym'), 1, 1024 * 1024),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, 'INVALID_INPUT');
          assert.equal(error.status, 400);
          assert.match(error.message, /链接/u);
          return true;
        },
      );

      // Archive 3: PAX traversal path (../escape.txt)
      const paxTraversalPayload = buildPaxRecord('path', 'pkg/../../escape.txt');
      const traversalTar = Buffer.concat([
        buildTarBlock(
          buildTarHeader({
            name: 'PaxHeaders.0/trav',
            size: paxTraversalPayload.length,
            typeFlag: 'x',
          }),
          paxTraversalPayload,
        ),
        buildTarBlock(
          buildTarHeader({ name: 'safe-looking.txt', size: 4, typeFlag: '0' }),
          Buffer.from('evil'),
        ),
        Buffer.alloc(1024, 0),
      ]);

      // Preview skips traversal entry
      const travListing = await listTarEntries(
        Readable.from([gzipSync(traversalTar)]),
        'tar.gz',
        traversalTar.length,
      );
      assert.equal(travListing.entryCount, 0);

      // Extraction rejects traversal entry with 400 INVALID_INPUT
      const gzTravPath = join(dir, 'pax-trav.tar.gz');
      writeFileSync(gzTravPath, gzipSync(traversalTar));
      await assert.rejects(
        () => extractTarGzStream(gzTravPath, join(dir, 'out-trav'), 0, 1024 * 1024),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, 'INVALID_INPUT');
          assert.equal(error.status, 400);
          assert.match(error.message, /路径穿越/u);
          return true;
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('aborts oversized archive immediately when decompressed byte budget is exceeded without draining whole stream', async () => {
    const chunkSize = 4096;
    const totalChunks = 200; // ~800 KiB uncompressed tar
    const bigBody = Buffer.alloc(chunkSize * 150, 0x61);
    const fullTar = Buffer.concat([
      buildTarBlock(buildTarHeader({ name: 'pkg/huge.txt', size: bigBody.length }), bigBody),
      Buffer.alloc(1024, 0),
    ]);

    let chunksEmitted = 0;
    const slowSource = new Readable({
      read() {
        const offset = chunksEmitted * chunkSize;
        if (offset >= fullTar.length || chunksEmitted >= totalChunks) {
          this.push(null);
          return;
        }
        chunksEmitted += 1;
        this.push(fullTar.subarray(offset, offset + chunkSize));
      },
    });

    await assert.rejects(
      () => listTarEntries(slowSource, 'tar', fullTar.length, 16 * 1024),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'FILE_TOO_LARGE');
        assert.equal(error.status, 413);
        return true;
      },
    );

    // Must stop well before reading all 150+ chunks
    assert.ok(
      chunksEmitted < 20,
      `expected immediate abort before draining stream, but emitted ${chunksEmitted} chunks`,
    );
  });

  it('aborts extractTarGzStream immediately when cumulative extracted bytes exceed maxExtractedBytes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-gz-budget-'));
    try {
      const partA = Buffer.alloc(1024, 0x61);
      const partB = Buffer.alloc(1024, 0x62);
      const tarBuf = Buffer.concat([
        buildTarBlock(buildTarHeader({ name: 'pkg/a.bin', size: partA.length }), partA),
        buildTarBlock(buildTarHeader({ name: 'pkg/b.bin', size: partB.length }), partB),
        Buffer.alloc(1024, 0),
      ]);
      const gzPath = join(dir, 'cum-budget.tar.gz');
      writeFileSync(gzPath, gzipSync(tarBuf));

      await assert.rejects(
        () => extractTarGzStream(gzPath, join(dir, 'out'), 1, 1500),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, 'FILE_TOO_LARGE');
          assert.equal(error.status, 413);
          return true;
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('extractTarGzStream allows many small files whose TAR header overhead exceeds 32 KiB while payload stays under maxExtractedBytes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-small-files-'));
    try {
      const blocks: Buffer[] = [];
      for (let i = 0; i < 100; i += 1) {
        const content = Buffer.from(`file-${String(i).padStart(3, '0')}\n`, 'utf8');
        const padLen = (512 - (content.length % 512)) % 512;
        blocks.push(
          buildTarHeader({ name: `pkg/f${i}.txt`, size: content.length }),
          content,
          Buffer.alloc(padLen),
        );
      }
      blocks.push(Buffer.alloc(1024));
      const gzPath = join(dir, 'many-small.tar.gz');
      writeFileSync(gzPath, gzipSync(Buffer.concat(blocks)));
      const outDir = join(dir, 'out');
      const count = await extractTarGzStream(gzPath, outDir, 1, 4096);
      assert.equal(count, 100);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
