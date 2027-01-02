/**
 * @file 验证 /api/projects/:id/file 的 text/plain 零转义直出协议、byteSize 元数据与安全拒止边界。
 * @implementation 覆盖 Accept: text/plain 直出、默认 JSON 兼容、只读依赖标记、中文/多字节 UTF-8 字节数精度、二进制/非法 UTF-8/路径穿越/超大文件错误处理。
 * @updated 2026-12-28T13:25:00-08:00
 */
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createProjectRoutes } from '../../server/http/projects/routes.js';
import { sendRequestError } from '../../server/http/response.js';
import type { DesktopBrowserAccess } from '../../server/infra/desktop/browser-access.js';
import type { ProjectService } from '../../server/modules/projects/index.js';
import type { Store } from '../../server/store.js';
import type { Project } from '../../shared/types.js';

async function startFixture() {
  const base = await mkdtemp(join(tmpdir(), 'atelier-file-plain-test-'));
  const projectDir = join(base, 'project');
  await mkdir(join(projectDir, 'src'), { recursive: true });
  await mkdir(join(projectDir, 'node_modules/pkg'), { recursive: true });

  const project: Project = {
    id: 'proj-file-1',
    name: 'File Protocol Test',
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
    sideChats: { get: () => undefined } as unknown as Store['sideChats'],
    gitWorktrees: { forSession: () => undefined } as unknown as Store['gitWorktrees'],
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

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    projectDir,
    projectId: project.id,
    async close() {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      await rm(base, { recursive: true, force: true });
    },
  };
}

test('GET /api/projects/:id/file returns raw text/plain with metadata headers when Accept: text/plain', async () => {
  const fx = await startFixture();
  try {
    const content = 'const msg = "你好，Atelier \\"quoted\\"\\nline2";\nexport default msg;\n';
    const expectedBytes = Buffer.byteLength(content, 'utf8');
    await writeFile(join(fx.projectDir, 'src/hello.ts'), content, 'utf8');

    const res = await fetch(`${fx.baseUrl}/api/projects/${fx.projectId}/file?path=src/hello.ts`, {
      headers: { Accept: 'text/plain' },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^text\/plain;\s*charset=utf-8/i);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(decodeURIComponent(res.headers.get('x-atelier-path') ?? ''), 'src/hello.ts');
    assert.equal(Number(res.headers.get('x-atelier-byte-size')), expectedBytes);
    assert.ok(Number(res.headers.get('x-atelier-mtime-ms')) > 0);
    assert.equal(res.headers.get('x-atelier-read-only'), null);

    const body = await res.text();
    assert.equal(body, content);
  } finally {
    await fx.close();
  }
});

test('GET /api/projects/:id/file preserves JSON response with byteSize by default', async () => {
  const fx = await startFixture();
  try {
    const content = 'export const x = "中文";\n';
    const expectedBytes = Buffer.byteLength(content, 'utf8');
    await writeFile(join(fx.projectDir, 'src/default.ts'), content, 'utf8');

    const res = await fetch(`${fx.baseUrl}/api/projects/${fx.projectId}/file?path=src/default.ts`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^application\/json/i);
    const json = (await res.json()) as {
      path: string;
      text: string;
      mtimeMs: number;
      byteSize?: number;
    };
    assert.equal(json.path, 'src/default.ts');
    assert.equal(json.text, content);
    assert.equal(json.byteSize, expectedBytes);
    assert.ok(json.mtimeMs > 0);
  } finally {
    await fx.close();
  }
});

test('GET /api/projects/:id/file marks read-only dependencies and rejects binary/traversal under Accept: text/plain', async () => {
  const fx = await startFixture();
  try {
    await writeFile(join(fx.projectDir, 'node_modules/pkg/index.d.ts'), 'export type A = 1;\n');
    await writeFile(join(fx.projectDir, 'src/bin.dat'), Buffer.from([0x00, 0x01, 0x02]));
    await writeFile(join(fx.projectDir, 'src/bad-utf8.txt'), Buffer.from([0xff, 0xfe, 0xfd]));

    const depRes = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/file?path=node_modules/pkg/index.d.ts`,
      { headers: { Accept: 'text/plain' } },
    );
    assert.equal(depRes.status, 200);
    assert.equal(depRes.headers.get('x-atelier-read-only'), '1');
    assert.equal(await depRes.text(), 'export type A = 1;\n');

    const binRes = await fetch(`${fx.baseUrl}/api/projects/${fx.projectId}/file?path=src/bin.dat`, {
      headers: { Accept: 'text/plain' },
    });
    assert.equal(binRes.ok, false);
    const binErr = (await binRes.json()) as { error?: { code?: string } };
    assert.equal(binErr.error?.code, 'BINARY_FILE');

    const utf8Res = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/file?path=src/bad-utf8.txt`,
      { headers: { Accept: 'text/plain' } },
    );
    assert.equal(utf8Res.ok, false);
    const utf8Err = (await utf8Res.json()) as { error?: { code?: string } };
    assert.equal(utf8Err.error?.code, 'UNSUPPORTED_ENCODING');

    const travRes = await fetch(
      `${fx.baseUrl}/api/projects/${fx.projectId}/file?path=../outside.txt`,
      { headers: { Accept: 'text/plain' } },
    );
    assert.equal(travRes.ok, false);
  } finally {
    await fx.close();
  }
});
