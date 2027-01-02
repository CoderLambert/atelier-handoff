/**
 * @file 验证项目原始二进制/媒体文件只读流式接口的 MIME、Range、安全响应头与路径越界防护。
 * @implementation 通过真实本机 HTTP 服务与临时项目目录，端到端测试 GET/HEAD、206 Range、416 越界 Range、SVG 防 XSS 响应头、路径穿越/符号链接逃逸拦截及超大文件 413 拒止。
 * @updated 2026-12-22T18:10:00-08:00
 */
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createProjectRoutes } from '../../server/http/projects/routes.js';
import { sendRequestError } from '../../server/http/response.js';
import type { DesktopBrowserAccess } from '../../server/infra/desktop/browser-access.js';
import type { ProjectService } from '../../server/modules/projects/index.js';
import type { Store } from '../../server/store.js';
import type { Project } from '../../shared/types.js';

async function startFixture(options: { readonly maxRawBytes?: number } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'atelier-raw-file-test-'));
  const projectDir = join(base, 'project');
  const outsideDir = join(base, 'outside');
  await mkdir(projectDir, { recursive: true });
  await mkdir(outsideDir, { recursive: true });

  const project: Project = {
    id: 'proj-media-1',
    name: 'Media Test',
    path: projectDir,
    branch: 'main',
    available: true,
    createdAt: new Date().toISOString(),
  };

  const storeStub: Pick<Store, 'get' | 'sideChats' | 'gitWorktrees'> = {
    get: ((collection: string, id: string) => {
      if (collection === 'projects' && id === project.id) return project;
      throw new Error(`Not found: ${collection}/${id}`);
    }) as Store['get'],
    sideChats: {
      get: () => undefined,
    } as unknown as Store['sideChats'],
    gitWorktrees: {
      forSession: () => undefined,
    } as unknown as Store['gitWorktrees'],
  };

  const projectServiceStub: ProjectService = {
    list: async () => [project],
    bind: async () => ({ project, created: false }),
  } as unknown as ProjectService;

  const browserAccessStub: Pick<DesktopBrowserAccess, 'read' | 'update'> = {
    read: () => ({
      projectId: project.id,
      allowedOrigins: [],
      updatedAt: new Date().toISOString(),
    }),
    update: () => ({
      projectId: project.id,
      allowedOrigins: [],
      updatedAt: new Date().toISOString(),
    }),
  } as unknown as Pick<DesktopBrowserAccess, 'read' | 'update'>;

  const { route } = createProjectRoutes({
    projects: projectServiceStub,
    store: storeStub,
    worktrees: { resolveSession: async () => projectDir },
    browserAccess: browserAccessStub,
    pickDirectory: async () => projectDir,
    isShuttingDown: () => false,
    ...(options.maxRawBytes !== undefined ? { maxRawBytes: options.maxRawBytes } : {}),
  });

  const server: Server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const parts = url.pathname.split('/').filter(Boolean);
      const handled = await route({
        req,
        res,
        url,
        parts,
        method: req.method || 'GET',
      });
      if (!handled && !res.writableEnded) {
        res.writeHead(404);
        res.end('Not Found');
      }
    } catch (error) {
      sendRequestError(res, error);
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind test HTTP server');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    base,
    projectDir,
    outsideDir,
    projectId: project.id,
    baseUrl,
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(base, { recursive: true, force: true });
    },
  };
}

test('streams binary PNG intact with safe MIME, CSP sandbox, and HEAD metadata', async () => {
  const fx = await startFixture();
  try {
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0xff, 0xfe,
    ]);
    await mkdir(join(fx.projectDir, 'assets'), { recursive: true });
    await writeFile(join(fx.projectDir, 'assets/logo.png'), pngBytes);

    const url = `${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=${encodeURIComponent('assets/logo.png')}`;
    const res = await fetch(url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('content-security-policy'), "sandbox; default-src 'none'");
    assert.equal(res.headers.get('accept-ranges'), 'bytes');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('content-length'), String(pngBytes.length));
    const received = Buffer.from(await res.arrayBuffer());
    assert.deepEqual(received, pngBytes);

    const headRes = await fetch(url, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-type'), 'image/png');
    assert.equal(headRes.headers.get('content-length'), String(pngBytes.length));
    assert.equal((await headRes.arrayBuffer()).byteLength, 0);
  } finally {
    await fx.close();
  }
});

test('serves SVG with image/svg+xml and strict sandbox CSP, maps media MIMEs, and downgrades active HTML', async () => {
  const fx = await startFixture();
  try {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    await writeFile(join(fx.projectDir, 'icon.svg'), svg, 'utf8');
    await writeFile(join(fx.projectDir, 'page.html'), '<h1>hi</h1>', 'utf8');
    await writeFile(join(fx.projectDir, 'audio.ogg'), Buffer.from('OggS'));
    await writeFile(join(fx.projectDir, 'doc.pdf'), Buffer.from('%PDF-1.7'));
    await writeFile(join(fx.projectDir, 'empty.webp'), Buffer.alloc(0));

    const svgRes = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=icon.svg`,
    );
    assert.equal(svgRes.status, 200);
    assert.equal(svgRes.headers.get('content-type'), 'image/svg+xml');
    assert.equal(svgRes.headers.get('content-security-policy'), "sandbox; default-src 'none'");
    assert.equal(await svgRes.text(), svg);

    const htmlRes = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=page.html`,
    );
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get('content-type'), 'application/octet-stream');

    const oggRes = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=audio.ogg`,
    );
    assert.equal(oggRes.status, 200);
    assert.equal(oggRes.headers.get('content-type'), 'audio/ogg');

    const pdfRes = await fetch(`${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=doc.pdf`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');

    const emptyRes = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=empty.webp`,
    );
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.headers.get('content-type'), 'image/webp');
    assert.equal(emptyRes.headers.get('content-length'), '0');
  } finally {
    await fx.close();
  }
});

test('supports HTTP Range requests (206 Partial Content) and rejects invalid ranges with 416', async () => {
  const fx = await startFixture();
  try {
    const payload = Buffer.from('0123456789abcdef', 'utf8');
    await writeFile(join(fx.projectDir, 'clip.mp4'), payload);
    const url = `${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=clip.mp4`;

    const partial = await fetch(url, { headers: { Range: 'bytes=2-5' } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get('content-type'), 'video/mp4');
    assert.equal(partial.headers.get('content-range'), 'bytes 2-5/16');
    assert.equal(partial.headers.get('content-length'), '4');
    assert.equal(await partial.text(), '2345');

    const suffix = await fetch(url, { headers: { Range: 'bytes=-4' } });
    assert.equal(suffix.status, 206);
    assert.equal(suffix.headers.get('content-range'), 'bytes 12-15/16');
    assert.equal(await suffix.text(), 'cdef');

    const invalid = await fetch(url, { headers: { Range: 'bytes=50-60' } });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get('content-range'), 'bytes */16');
  } finally {
    await fx.close();
  }
});

test('blocks path traversal, escaping symlinks, and sensitive files while allowing read-only dependency media', async () => {
  const fx = await startFixture();
  try {
    await writeFile(join(fx.outsideDir, 'secret.png'), Buffer.from([1, 2, 3, 4]));
    await symlink(join(fx.outsideDir, 'secret.png'), join(fx.projectDir, 'escape.png'));
    await writeFile(join(fx.projectDir, '.env'), 'SECRET=1', 'utf8');
    await mkdir(join(fx.projectDir, 'node_modules/pkg/assets'), { recursive: true });
    await writeFile(join(fx.projectDir, 'node_modules/pkg/assets/badge.svg'), '<svg/>', 'utf8');

    const traversal = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=${encodeURIComponent('../outside/secret.png')}`,
    );
    assert.equal(traversal.status, 403);

    const escaped = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=escape.png`,
    );
    assert.equal(escaped.status, 403);

    const sensitive = await fetch(`${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=.env`);
    assert.equal(sensitive.status, 403);

    const depAsset = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=${encodeURIComponent('node_modules/pkg/assets/badge.svg')}`,
    );
    assert.equal(depAsset.status, 200);
    assert.equal(depAsset.headers.get('content-type'), 'image/svg+xml');
    assert.equal(depAsset.headers.get('x-atelier-read-only'), '1');
  } finally {
    await fx.close();
  }
});

test('returns 413 FILE_TOO_LARGE when raw media exceeds configured limit', async () => {
  const fx = await startFixture({ maxRawBytes: 16 });
  try {
    await writeFile(join(fx.projectDir, 'big.pdf'), Buffer.alloc(32, 0x41));
    const res = await fetch(`${fx.baseUrl}/api/projects/${fx.projectId}/files/raw?path=big.pdf`);
    assert.equal(res.status, 413);
  } finally {
    await fx.close();
  }
});

test('maps Office and spreadsheet extensions to safe MIME types', async () => {
  const { resolveRawMediaMimeType } = await import('#server/http/projects/raw-file.js');
  assert.equal(
    resolveRawMediaMimeType('docs/proposal.docx'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  assert.equal(
    resolveRawMediaMimeType('sheets/budget.xlsx'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  assert.equal(resolveRawMediaMimeType('sheets/legacy.xls'), 'application/vnd.ms-excel');
  assert.equal(resolveRawMediaMimeType('data/table.csv'), 'text/csv; charset=utf-8');
  assert.equal(
    resolveRawMediaMimeType('data/table.tsv'),
    'text/tab-separated-values; charset=utf-8',
  );
  assert.equal(
    resolveRawMediaMimeType('sheets/macro.xlsm'),
    'application/vnd.ms-excel.sheet.macroEnabled.12',
  );
  assert.equal(
    resolveRawMediaMimeType('sheets/budget.ods'),
    'application/vnd.oasis.opendocument.spreadsheet',
  );
});
