/**
 * @file 校验只读压缩包目录/条目流、PPTX 幻灯片解析与 500 MiB 原始文件流边界。
 * @implementation 使用内存生成的真实 ZIP / TAR.GZ / PPTX 夹具，覆盖列表、单条目安全流式读取（CSP + nosniff）、路径穿越拒绝与 PPTX 文本/表格/备注/图片解析。
 * @updated 2026-12-22T23:32:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  detectArchiveFormat,
  inspectProjectPptxDeck,
  listProjectArchiveEntries,
  normalizeSafeArchiveEntryPath,
  streamProjectArchiveEntry,
} from '#server/http/projects/archive-preview.js';
import { parsePaxRecords } from '#server/http/projects/archive-tar.js';
import { buildArchiveTree } from '../frontend/src/components/preview/pro-archive-utils.js';
import {
  DEFAULT_MAX_RAW_FILE_BYTES,
  resolveArchiveEntryMimeType,
  resolveRawMediaMimeType,
} from '#server/http/projects/raw-file.js';

function makeTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'atelier-archive-test-'));
}

function createTarBuffer(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512, 0);
    header.write(entry.name, 0, 100, 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(`${entry.content.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
    header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii');
    header.fill(0x20, 148, 156);
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');

    let checksum = 0;
    for (let i = 0; i < 512; i += 1) {
      checksum += header[i] ?? 0;
    }
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
    blocks.push(header);

    blocks.push(entry.content);
    const remainder = entry.content.length % 512;
    if (remainder !== 0) {
      blocks.push(Buffer.alloc(512 - remainder, 0));
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

function createZipViaPython(targetPath: string, files: Record<string, string | Buffer>): void {
  const payload = Object.entries(files).map(([name, value]) => ({
    name,
    b64: (typeof value === 'string' ? Buffer.from(value, 'utf8') : value).toString('base64'),
  }));
  const script = `
import base64, json, sys, zipfile
target = sys.argv[1]
items = json.loads(sys.argv[2])
with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    for item in items:
        zf.writestr(item['name'], base64.b64decode(item['b64']))
`;
  execFileSync('python3', ['-c', script, targetPath, JSON.stringify(payload)]);
}

async function runArchiveStreamRequest(
  directory: string,
  relativePath: string,
  entryPath: string,
  maxEntryBytes?: number,
): Promise<{ status: number; headers: Record<string, string>; body: Buffer }> {
  const server = createServer(async (_req: IncomingMessage, res: ServerResponse) => {
    try {
      await streamProjectArchiveEntry({
        res,
        directory,
        relativePath,
        entryPath,
        ...(maxEntryBytes !== undefined ? { maxEntryBytes } : {}),
      });
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
          ? err.status
          : 500;
      res.statusCode = status;
      res.end(err instanceof Error ? err.message : String(err));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/`);
    const body = Buffer.from(await response.arrayBuffer());
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    return { status: response.status, headers, body };
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('raw-file limits & MIME types', () => {
  it('raises default raw media streaming limit to 500 MiB and maps archive/pptx MIME types', () => {
    assert.equal(DEFAULT_MAX_RAW_FILE_BYTES, 500 * 1024 * 1024);
    assert.equal(
      resolveRawMediaMimeType('平台产品介绍.pptx'),
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    assert.equal(resolveRawMediaMimeType('docs.md.zip'), 'application/zip');
    assert.equal(resolveRawMediaMimeType('gitlabRepo.tar.gz'), 'application/gzip');
    assert.equal(resolveArchiveEntryMimeType('notes/readme.md'), 'text/markdown; charset=utf-8');
    assert.equal(resolveArchiveEntryMimeType('pages/index.html'), 'text/plain; charset=utf-8');
    assert.equal(resolveArchiveEntryMimeType('assets/diagram.png'), 'image/png');
  });
});

describe('archive-preview helpers', () => {
  it('detects supported archive formats and normalizes safe paths', () => {
    assert.equal(detectArchiveFormat('docs.md.zip'), 'zip');
    assert.equal(detectArchiveFormat('deck.pptx'), 'zip');
    assert.equal(detectArchiveFormat('repo.tar.gz'), 'tar.gz');
    assert.equal(detectArchiveFormat('repo.tgz'), 'tar.gz');
    assert.equal(detectArchiveFormat('repo.tar'), 'tar');
    assert.equal(detectArchiveFormat('notes.txt'), null);

    assert.equal(normalizeSafeArchiveEntryPath('docs/readme.md'), 'docs/readme.md');
    assert.equal(normalizeSafeArchiveEntryPath('docs\\nested\\a.txt'), 'docs/nested/a.txt');
    assert.equal(normalizeSafeArchiveEntryPath('../etc/passwd'), null);
    assert.equal(normalizeSafeArchiveEntryPath('/abs/path.txt'), null);
    assert.equal(normalizeSafeArchiveEntryPath('a/../../b.txt'), null);
  });
});

describe('project archive & PPTX inspection', () => {
  it('lists and streams entries from .zip and .tar.gz with sandbox headers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-archive-test-'));
    try {
      const zipPath = join(dir, 'docs.md.zip');
      createZipViaPython(zipPath, {
        'docs/intro.md': '# Hello Zip\n\nContent inside archive.',
        'docs/data.json': '{"ok":true}',
      });

      const listing = await listProjectArchiveEntries({
        directory: dir,
        relativePath: 'docs.md.zip',
      });
      assert.equal(listing.format, 'zip');
      assert.equal(listing.truncated, false);
      assert.deepEqual(
        listing.entries.map((entry) => entry.path),
        ['docs/data.json', 'docs/intro.md'],
      );

      const streamed = await runArchiveStreamRequest(dir, 'docs.md.zip', 'docs/intro.md');
      assert.equal(streamed.status, 200);
      assert.equal(streamed.body.toString('utf8'), '# Hello Zip\n\nContent inside archive.');
      assert.equal(streamed.headers['x-content-type-options'], 'nosniff');
      assert.match(streamed.headers['content-security-policy'] ?? '', /sandbox/i);

      const traversal = await runArchiveStreamRequest(dir, 'docs.md.zip', '../evil.txt');
      assert.equal(traversal.status, 400);

      const tarGzPath = join(dir, 'repo.tar.gz');
      const tarBytes = createTarBuffer([
        { name: 'repo/README.md', content: Buffer.from('# Repo Tar\n', 'utf8') },
        { name: 'repo/src/index.ts', content: Buffer.from('export const x = 1;\n', 'utf8') },
      ]);
      writeFileSync(tarGzPath, gzipSync(tarBytes));

      const tarListing = await listProjectArchiveEntries({
        directory: dir,
        relativePath: 'repo.tar.gz',
      });
      assert.equal(tarListing.format, 'tar.gz');
      assert.deepEqual(
        tarListing.entries.map((entry) => entry.path),
        ['repo/README.md', 'repo/src/index.ts'],
      );

      const tarEntry = await runArchiveStreamRequest(dir, 'repo.tar.gz', 'repo/src/index.ts');
      assert.equal(tarEntry.status, 200);
      assert.equal(tarEntry.body.toString('utf8'), 'export const x = 1;\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects symlinks escaping the project root', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-archive-sym-'));
    const outsideDir = mkdtempSync(join(tmpdir(), 'atelier-archive-outside-'));
    try {
      const outsideZip = join(outsideDir, 'secret.zip');
      createZipViaPython(outsideZip, { 'secret.txt': 'nope' });
      symlinkSync(outsideZip, join(dir, 'linked.zip'));
      await assert.rejects(
        () => listProjectArchiveEntries({ directory: dir, relativePath: 'linked.zip' }),
        /符号链接|路径|不允许|403|400/u,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it('inspects .pptx slides, tables, speaker notes, and embedded media', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-pptx-test-'));
    try {
      const pptxPath = join(dir, 'deck.pptx');
      const png1x1 = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      );
      createZipViaPython(pptxPath, {
        'ppt/slides/slide1.xml': `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
       xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld><p:spTree>
    <p:sp><p:txBody><a:p><a:r><a:t>Platform Overview</a:t></a:r></a:p><a:p><a:r><a:t>Zero-copy streaming &amp; archive browsing</a:t></a:r></a:p></p:txBody></p:sp>
    <p:pic><p:nvPicPr><p:cNvPr id="4" name="Architecture Diagram"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic>
    <a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>Format</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>Engine</a:t></a:r></a:p></a:txBody></a:tc></a:tr><a:tr><a:tc><a:txBody><a:p><a:r><a:t>PPTX</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>yauzl XML</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl>
  </p:spTree></p:cSld>
</p:sld>`,
        'ppt/slides/_rels/slide1.xml.rels': `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>
</Relationships>`,
        'ppt/notesSlides/notesSlide1.xml': `<?xml version="1.0" encoding="UTF-8"?>
<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Remember to highlight the 500 MiB cap.</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
</p:notes>`,
        'ppt/media/image1.png': png1x1,
      });

      const deck = await inspectProjectPptxDeck({
        directory: dir,
        relativePath: 'deck.pptx',
      });
      assert.equal(deck.slideCount, 1);
      assert.equal(deck.truncated, false);
      const slide = deck.slides[0];
      assert.ok(slide);
      assert.equal(slide.title, 'Platform Overview');
      assert.deepEqual(slide.paragraphs, ['Zero-copy streaming & archive browsing']);
      assert.deepEqual(slide.tables, [
        [
          ['Format', 'Engine'],
          ['PPTX', 'yauzl XML'],
        ],
      ]);
      assert.equal(slide.notes, 'Remember to highlight the 500 MiB cap.');
      assert.deepEqual(slide.images, [
        { entryPath: 'ppt/media/image1.png', name: 'image1.png' },
      ]);

      // Embedded PPTX image can be streamed via archive entry endpoint
      const imgResp = await runArchiveStreamRequest(dir, 'deck.pptx', 'ppt/media/image1.png');
      assert.equal(imgResp.status, 200);
      assert.equal(imgResp.headers['content-type'], 'image/png');
      assert.equal(imgResp.body.length, png1x1.length);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('archive & pptx security boundaries and contract tests', () => {
  it('matches frontend buildArchiveTree contract directly with server listProjectArchiveEntries output', async () => {
    const dir = makeTempDir();
    try {
      const zipPath = join(dir, 'contract.zip');
      createZipViaPython(zipPath, {
        'docs/intro.md': '# Contract',
        'README.md': 'Root readme',
      });
      const listing = await listProjectArchiveEntries({ directory: dir, relativePath: 'contract.zip' });
      assert.equal(listing.entryCount, 2);
      const tree = buildArchiveTree(listing.entries);
      assert.equal(tree.length, 2);
      assert.equal(tree[0]?.kind, 'dir');
      assert.equal(tree[0]?.name, 'docs');
      assert.equal(tree[0]?.children[0]?.kind, 'file');
      assert.equal(tree[0]?.children[0]?.size, Buffer.byteLength('# Contract'));
      assert.equal(tree[1]?.kind, 'file');
      assert.equal(tree[1]?.name, 'README.md');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects zip/tar entry exceeding decompression cap with 413 FILE_TOO_LARGE', async () => {
    const dir = makeTempDir();
    try {
      const zipPath = join(dir, 'bomb.zip');
      createZipViaPython(zipPath, {
        'big.txt': 'A'.repeat(4096),
      });
      const resp = await runArchiveStreamRequest(dir, 'bomb.zip', 'big.txt', 1024);
      assert.equal(resp.status, 413);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips symlink entries inside .zip and .tar archives', async () => {
    const dir = makeTempDir();
    try {
      const zipPath = join(dir, 'symlinks.zip');
      const tarPath = join(dir, 'symlinks.tar.gz');
      execFileSync('python3', [
        '-c',
        `
import io, sys, tarfile, zipfile
zp, tp = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zp, 'w') as zf:
    zf.writestr('safe.txt', 'ok')
    info = zipfile.ZipInfo('link.txt')
    info.create_system = 3
    info.external_attr = (0o120777 << 16)
    zf.writestr(info, '/etc/passwd')
with tarfile.open(tp, 'w:gz') as tf:
    data = b'ok'
    ti = tarfile.TarInfo('safe.txt')
    ti.size = len(data)
    tf.addfile(ti, io.BytesIO(data))
    si = tarfile.TarInfo('link.txt')
    si.type = tarfile.SYMTYPE
    si.linkname = '/etc/passwd'
    tf.addfile(si)
`,
        zipPath,
        tarPath,
      ]);

      const zipListing = await listProjectArchiveEntries({ directory: dir, relativePath: 'symlinks.zip' });
      assert.deepEqual(zipListing.entries.map((e) => e.path), ['safe.txt']);
      const zipLinkResp = await runArchiveStreamRequest(dir, 'symlinks.zip', 'link.txt');
      assert.equal(zipLinkResp.status, 404);

      const tarListing = await listProjectArchiveEntries({ directory: dir, relativePath: 'symlinks.tar.gz' });
      assert.deepEqual(tarListing.entries.map((e) => e.path), ['safe.txt']);
      const tarLinkResp = await runArchiveStreamRequest(dir, 'symlinks.tar.gz', 'link.txt');
      assert.equal(tarLinkResp.status, 404);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('decodes multi-byte UTF-8 PAX CJK filenames and GNU LongLink paths accurately', async () => {
    const paxLine = 'path=文档/平台产品介绍.md\n';
    const byteLen = Buffer.byteLength(paxLine, 'utf8') + String(Buffer.byteLength(paxLine, 'utf8') + 3).length + 1;
    const paxBuf = Buffer.from(`${byteLen} ${paxLine}`, 'utf8');
    const parsed = parsePaxRecords(paxBuf);
    assert.equal(parsed.path, '文档/平台产品介绍.md');

    const dir = makeTempDir();
    try {
      const tarGzPath = join(dir, 'unicode-pax.tar.gz');
      const longPath = `${'nested-directory-segment/'.repeat(5)}中文报告.md`;
      execFileSync('python3', [
        '-c',
        `
import io, sys, tarfile
tp, lp = sys.argv[1], sys.argv[2]
with tarfile.open(tp, 'w:gz', format=tarfile.PAX_FORMAT) as tf:
    for name, content in [('文档/平台产品介绍.md', '# 中文 PAX'), (lp, 'long path ok')]:
        data = content.encode('utf-8')
        ti = tarfile.TarInfo(name)
        ti.size = len(data)
        tf.addfile(ti, io.BytesIO(data))
`,
        tarGzPath,
        longPath,
      ]);

      const listing = await listProjectArchiveEntries({ directory: dir, relativePath: 'unicode-pax.tar.gz' });
      const paths = listing.entries.map((e) => e.path);
      assert.ok(paths.includes('文档/平台产品介绍.md'));
      assert.ok(paths.includes(longPath));

      const resp = await runArchiveStreamRequest(dir, 'unicode-pax.tar.gz', '文档/平台产品介绍.md');
      assert.equal(resp.status, 200);
      assert.equal(resp.body.toString('utf8'), '# 中文 PAX');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves OOXML package-relative /ppt/media paths and single-quoted non-self-closing Relationship tags', async () => {
    const dir = makeTempDir();
    try {
      const pptxPath = join(dir, 'alt-rels.pptx');
      const png1x1 = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      );
      createZipViaPython(pptxPath, {
        'ppt/slides/slide1.xml': `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Alt Rels</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
        'ppt/slides/_rels/slide1.xml.rels': `<Relationships><Relationship Id='rId1' Type='http://schemas.openxmlformats.org/officeDocument/2006/relationships/image' Target='/ppt/media/banner.png'></Relationship></Relationships>`,
        'ppt/media/banner.png': png1x1,
      });
      const deck = await inspectProjectPptxDeck({ directory: dir, relativePath: 'alt-rels.pptx' });
      assert.equal(deck.slides[0]?.title, 'Alt Rels');
      assert.deepEqual(deck.slides[0]?.images, [{ entryPath: 'ppt/media/banner.png', name: 'banner.png' }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects corrupt zip and tar.gz archives cleanly', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(join(dir, 'bad.zip'), 'not a real zip file');
      writeFileSync(join(dir, 'bad.tar.gz'), 'not a real gzip file');
      await assert.rejects(() => listProjectArchiveEntries({ directory: dir, relativePath: 'bad.zip' }));
      await assert.rejects(() => listProjectArchiveEntries({ directory: dir, relativePath: 'bad.tar.gz' }));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('real-world archive & positioned PPTX canvas regression tests', () => {
  it('handles Windows backslash paths and legacy GB18030 Chinese filenames in .zip without crashing', async () => {
    const dir = makeTempDir();
    try {
      const zipPath = join(dir, 'win-gbk.zip');
      execFileSync('python3', [
        '-c',
        `
import struct, sys, zlib
# Craft a minimal valid ZIP with a Windows backslash GBK filename (GP flag 0x0000, not UTF-8)
name_bytes = '文档\\平台介绍.md'.encode('gb18030')
data = b'# Win GBK'
crc = zlib.crc32(data) & 0xffffffff
local = struct.pack('<IHHHHHIIIHH', 0x04034b50, 20, 0, 0, 0, 0, crc, len(data), len(data), len(name_bytes), 0) + name_bytes + data
cd_off = len(local)
central = struct.pack('<IHHHHHHIIIHHHHHII', 0x02014b50, 20, 20, 0, 0, 0, 0, crc, len(data), len(data), len(name_bytes), 0, 0, 0, 0, 0, 0) + name_bytes
eocd = struct.pack('<IHHHHIIH', 0x06054b50, 0, 0, 1, 1, len(central), cd_off, 0)
with open(sys.argv[1], 'wb') as f:
    f.write(local + central + eocd)
`,
        zipPath,
      ]);
      const listing = await listProjectArchiveEntries({ directory: dir, relativePath: 'win-gbk.zip' });
      assert.deepEqual(listing.entries.map((e) => e.path), ['文档/平台介绍.md']);
      const resp = await runArchiveStreamRequest(dir, 'win-gbk.zip', '文档/平台介绍.md');
      assert.equal(resp.status, 200);
      assert.equal(resp.body.toString('utf8'), '# Win GBK');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('extracts EMU positioned shapes, images, bgColor, and non-contiguous slide250.xml from .pptx', async () => {
    const dir = makeTempDir();
    try {
      const pptxPath = join(dir, 'positioned.pptx');
      const png1x1 = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      );
      createZipViaPython(pptxPath, {
        'ppt/presentation.xml': `<p:presentation><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
        'ppt/slides/slide250.xml': `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:cSld>
            <p:bg><p:bgPr><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill></p:bgPr></p:bg>
            <p:spTree>
              <p:sp>
                <p:spPr><a:xfrm><a:off x="609600" y="685800"/><a:ext cx="6096000" cy="1371600"/></a:xfrm><a:solidFill><a:srgbClr val="EEF2FF"/></a:solidFill></p:spPr>
                <p:txBody><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="2400" b="1"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:rPr><a:t>01 平台定位对比</a:t></a:r></a:p></p:txBody>
              </p:sp>
              <p:pic>
                <p:blipFill><a:blip r:embed="rId1"/></p:blipFill>
                <p:spPr><a:xfrm><a:off x="6096000" y="1371600"/><a:ext cx="3048000" cy="1714500"/></a:xfrm></p:spPr>
              </p:pic>
            </p:spTree>
          </p:cSld>
        </p:sld>`,
        'ppt/slides/_rels/slide250.xml.rels': `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/chart.png"/></Relationships>`,
        'ppt/media/chart.png': png1x1,
      });
      const deck = await inspectProjectPptxDeck({ directory: dir, relativePath: 'positioned.pptx' });
      assert.equal(deck.slideWidth, 12192000);
      assert.equal(deck.slideHeight, 6858000);
      assert.equal(deck.slides.length, 1);
      const slide = deck.slides[0];
      assert.equal(slide?.bgColor, '#F8FAFC');
      assert.equal(slide?.elements?.length, 2);
      const shape = slide?.elements?.[0];
      assert.equal(shape?.kind, 'shape');
      if (shape?.kind === 'shape') {
        assert.equal(shape.x, 5);
        assert.equal(shape.y, 10);
        assert.equal(shape.w, 50);
        assert.equal(shape.fillColor, '#EEF2FF');
        assert.equal(shape.paragraphs[0]?.text, '01 平台定位对比');
        assert.equal(shape.paragraphs[0]?.fontSizePt, 24);
        assert.equal(shape.paragraphs[0]?.bold, true);
        assert.equal(shape.paragraphs[0]?.color, '#1E293B');
        assert.equal(shape.paragraphs[0]?.align, 'center');
      }
      const img = slide?.elements?.[1];
      assert.equal(img?.kind, 'image');
      if (img?.kind === 'image') {
        assert.equal(img.entryPath, 'ppt/media/chart.png');
        assert.equal(img.x, 50);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('extracts slide bgImage, shape blipFill images, AlternateContent pics, and placeholder shapes without xfrm', async () => {
    const dir = makeTempDir();
    try {
      const pptxPath = join(dir, 'rich-media.pptx');
      const png1x1 = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      );
      createZipViaPython(pptxPath, {
        'ppt/presentation.xml': `<p:presentation><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
        'ppt/slides/slide1.xml': `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
          <p:cSld>
            <p:bg><p:bgPr><a:blipFill><a:blip r:embed="rIdBg"/></a:blipFill></p:bgPr></p:bg>
            <p:spTree>
              <p:sp>
                <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr>
                <p:spPr/>
                <p:txBody><a:p><a:r><a:t>MaomaoClaw 详解</a:t></a:r></a:p></p:txBody>
              </p:sp>
              <p:sp>
                <p:spPr><a:xfrm><a:off x="609600" y="685800"/><a:ext cx="3048000" cy="1714500"/></a:xfrm><a:blipFill><a:blip r:embed="rIdShape"/></a:blipFill></p:spPr>
                <p:txBody><a:p><a:r><a:t>Card</a:t></a:r></a:p></p:txBody>
              </p:sp>
              <mc:AlternateContent>
                <mc:Choice Requires="a14"/>
                <mc:Fallback>
                  <p:pic>
                    <p:blipFill><a:blip r:embed="rIdAlt"/></p:blipFill>
                    <p:spPr><a:xfrm><a:off x="6096000" y="685800"/><a:ext cx="3048000" cy="1714500"/></a:xfrm></p:spPr>
                  </p:pic>
                </mc:Fallback>
              </mc:AlternateContent>
            </p:spTree>
          </p:cSld>
        </p:sld>`,
        'ppt/slides/_rels/slide1.xml.rels': `<Relationships>
          <Relationship Id="rIdBg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/bg.png"/>
          <Relationship Id="rIdShape" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/card.png"/>
          <Relationship Id="rIdAlt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/alt.png"/>
        </Relationships>`,
        'ppt/media/bg.png': png1x1,
        'ppt/media/card.png': png1x1,
        'ppt/media/alt.png': png1x1,
      });
      const deck = await inspectProjectPptxDeck({ directory: dir, relativePath: 'rich-media.pptx' });
      const slide = deck.slides[0];
      assert.equal(slide?.bgImage?.entryPath, 'ppt/media/bg.png');
      assert.equal(slide?.elements?.length, 3);
      assert.equal(slide?.elements?.[0]?.kind, 'shape');
      if (slide?.elements?.[1]?.kind === 'shape') {
        assert.equal(slide.elements[1].imageEntryPath, 'ppt/media/card.png');
      }
      if (slide?.elements?.[2]?.kind === 'image') {
        assert.equal(slide.elements[2].entryPath, 'ppt/media/alt.png');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
