/**
 * @file 验证客户端静态资源服务的 MIME 白名单（含字体与 worker）、缓存头、CSP 与路径逃逸防护。
 * @implementation 启动临时 createApp 实例测试哈希静态资源（JS/TTF/WOFF）、PDF worker 与越界/符号链接 404 隔离。
 * @updated 2026-12-22T12:51:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server/app.js';

test('client server serves hashed Vite assets and confines reads to the build', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-client-assets-'));
  const assets = join(root, 'dist/client/assets');
  const file = '/assets/index-12345678.js';
  const codiconFont = '/assets/codicon-MIjLT6Vj.ttf';
  const woffFont = '/assets/KaTeX_Main-Dr94JaBh.woff';
  const pdfWorker = '/vendor/pdfjs/pdf.worker.min.mjs';
  const vendor = join(root, 'dist/client/vendor/pdfjs');
  await mkdir(assets, { recursive: true });
  await mkdir(vendor, { recursive: true });
  await writeFile(join(vendor, 'pdf.worker.min.mjs'), 'export {};');
  await writeFile(join(vendor, 'other.mjs'), 'export {};');
  await writeFile(
    join(root, 'dist/client/favicon.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  );
  await writeFile(
    join(root, 'dist/client/index.html'),
    `<script type="module" src="${file}"></script>`,
  );
  await writeFile(join(assets, 'index-12345678.js'), 'export {};');
  await writeFile(join(assets, 'codicon-MIjLT6Vj.ttf'), Buffer.from([0x00, 0x01, 0x00, 0x00]));
  await writeFile(join(assets, 'KaTeX_Main-Dr94JaBh.woff'), Buffer.from('wOFF'));
  await writeFile(join(root, 'outside.js'), 'private');
  await symlink(join(root, 'outside.js'), join(assets, 'escape-12345678.js'));
  const app = await createApp({ root, data: join(root, 'data') });
  try {
    await new Promise<void>((done) => app.server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
    const index = await fetch(base);
    assert.equal(index.status, 200);
    assert.equal(index.headers.get('cache-control'), 'no-cache');
    assert.match(index.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    assert.ok((await index.text()).includes(file));
    const asset = await fetch(base + file, { method: 'HEAD' });
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('cache-control') ?? '', /immutable/);
    assert.match(asset.headers.get('content-type') ?? '', /text\/javascript/);
    assert.equal(await asset.text(), '');
    const ttfRes = await fetch(base + codiconFont);
    assert.equal(ttfRes.status, 200);
    assert.equal(ttfRes.headers.get('content-type'), 'font/ttf');
    assert.match(ttfRes.headers.get('cache-control') ?? '', /immutable/);
    const woffRes = await fetch(base + woffFont);
    assert.equal(woffRes.status, 200);
    assert.equal(woffRes.headers.get('content-type'), 'font/woff');
    const favicon = await fetch(base + '/favicon.svg');
    assert.equal(favicon.status, 200);
    assert.equal(favicon.headers.get('content-type'), 'image/svg+xml');
    assert.equal(favicon.headers.get('cache-control'), 'no-cache');
    const worker = await fetch(base + pdfWorker);
    assert.equal(worker.status, 200);
    assert.match(worker.headers.get('content-type') ?? '', /text\/javascript/);
    assert.equal(worker.headers.get('cache-control'), 'no-cache');
    assert.equal(await worker.text(), 'export {};');
    for (const path of [
      '/vendor/pdfjs/other.mjs',
      '/assets/escape-12345678.js',
      '/outside.js',
      '/api/unknown',
      '/assets/missing-12345678.js',
    ]) {
      assert.equal((await fetch(base + path)).status, 404, path);
    }
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
