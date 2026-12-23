/**
 * @file 验证 M5 T5.4 @external/ 只读标准库虚拟路径协议、前置路由窄拦截、initializeTimeoutMs 与设置热推。
 * @implementation 覆盖含空格/#/?/Windows 盘符的 @external/ 往返编解码、sessionId 静默忽略并按 projectId 鉴权、~/.ssh 与 $ATELIER_DATA_DIR 拦截、1MB/二进制拦截、保存 403 拒绝与初始化超时分级。
 * @updated 2026-12-22T04:08:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createLspRoutes } from '#server/http/lsp/routes.js';
import {
  createExternalReadRootRegistry,
  decodeExternalVirtualPath,
  encodeExternalVirtualPath,
  isDeniedCredentialOrDataPath,
} from '#server/modules/lsp/external-locations.js';
import { createStdioLspClient } from '#server/modules/lsp/jsonrpc-client.js';
import { createLspManager } from '#server/modules/lsp/manager.js';

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-t54-'));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('T5.4: encodeExternalVirtualPath & decodeExternalVirtualPath round-trip spaces, #, ?, %, POSIX, and Windows drive paths', () => {
  const posixSpecial = '/usr/lib/go 1.22/src/fmt/print#1?v=2%20.go';
  const encodedPosix = encodeExternalVirtualPath(posixSpecial);
  assert.equal(encodedPosix, '@external/usr/lib/go 1.22/src/fmt/print#1?v=2%20.go');
  assert.equal(decodeExternalVirtualPath(encodedPosix), posixSpecial);

  const winPath = 'C:\\Go\\src\\fmt\\print.go';
  const encodedWin = encodeExternalVirtualPath(winPath);
  assert.equal(encodedWin, '@external/c:/Go/src/fmt/print.go');
  assert.equal(decodeExternalVirtualPath(encodedWin), 'c:/Go/src/fmt/print.go');

  // Traversal attempts are rejected
  assert.equal(decodeExternalVirtualPath('@external/usr/lib/../../etc/passwd'), null);
  assert.equal(decodeExternalVirtualPath('src/app.ts'), null);
});

test('T5.4: external-locations denies credential files, $ATELIER_DATA_DIR, escaping symlinks, binary files, and >1MB files', async () => {
  await withTempDir(async (dir) => {
    const allowedRoot = join(dir, 'stdlib');
    const dataDir = join(dir, 'atelier-data');
    const sshDir = join(allowedRoot, '.ssh');
    await mkdir(sshDir, { recursive: true });
    await mkdir(dataDir, { recursive: true });

    const okFile = join(allowedRoot, 'fmt', 'print.go');
    await mkdir(join(allowedRoot, 'fmt'), { recursive: true });
    await writeFile(okFile, 'package fmt\nfunc Println() {}\n', 'utf8');

    const sshKey = join(sshDir, 'id_rsa');
    await writeFile(sshKey, 'PRIVATE KEY', 'utf8');

    const envFile = join(allowedRoot, '.env.local');
    await writeFile(envFile, 'SECRET=1', 'utf8');

    const pemFile = join(allowedRoot, 'cert.pem');
    await writeFile(pemFile, 'CERT', 'utf8');

    const binFile = join(allowedRoot, 'lib.so');
    await writeFile(binFile, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01]));

    const hugeFile = join(allowedRoot, 'huge.txt');
    await writeFile(hugeFile, 'a'.repeat(1024 * 1024 + 16), 'utf8');

    const outsideSecret = join(dir, 'outside.txt');
    await writeFile(outsideSecret, 'top secret', 'utf8');
    const escapeLink = join(allowedRoot, 'escape.go');
    await symlink(outsideSecret, escapeLink);

    const dataSecret = join(dataDir, 'db.sqlite');
    await writeFile(dataSecret, 'db', 'utf8');

    const registry = createExternalReadRootRegistry({ dataDir });
    registry.registerRoots('p1', [allowedRoot, dataDir]);

    // Allowed file succeeds
    const readOk = await registry.readExternalFile('p1', encodeExternalVirtualPath(okFile));
    assert.equal(readOk.readOnly, true);
    assert.equal(readOk.mtimeMs, 0);
    assert.match(readOk.text, /package fmt/);

    // Credential & dataDir checks
    assert.equal(isDeniedCredentialOrDataPath(sshKey, dataDir), true);
    assert.equal(isDeniedCredentialOrDataPath(envFile, dataDir), true);
    assert.equal(isDeniedCredentialOrDataPath(pemFile, dataDir), true);
    assert.equal(isDeniedCredentialOrDataPath(dataSecret, dataDir), true);

    await assert.rejects(() => registry.readExternalFile('p1', encodeExternalVirtualPath(sshKey)), {
      code: 'PATH_DENIED',
    });
    await assert.rejects(
      () => registry.readExternalFile('p1', encodeExternalVirtualPath(envFile)),
      {
        code: 'PATH_DENIED',
      },
    );
    await assert.rejects(
      () => registry.readExternalFile('p1', encodeExternalVirtualPath(dataSecret)),
      { code: 'PATH_DENIED' },
    );
    await assert.rejects(
      () => registry.readExternalFile('p1', encodeExternalVirtualPath(escapeLink)),
      { code: 'PATH_DENIED' },
    );
    await assert.rejects(
      () => registry.readExternalFile('p1', encodeExternalVirtualPath(binFile)),
      {
        code: 'PATH_DENIED',
      },
    );
    await assert.rejects(
      () => registry.readExternalFile('p1', encodeExternalVirtualPath(hugeFile)),
      {
        code: 'FILE_TOO_LARGE',
      },
    );
    // Different projectId is denied
    await assert.rejects(() => registry.readExternalFile('p2', encodeExternalVirtualPath(okFile)), {
      code: 'PATH_DENIED',
    });
  });
});

test('T5.4: HTTP lsp/routes narrows GET /api/projects/:id/file?path=@external/..., silently ignores sessionId, passes normal files through, and blocks PUT save with 403', async () => {
  await withTempDir(async (dir) => {
    const projectRoot = join(dir, 'repo');
    const stdlibRoot = join(dir, 'go-stdlib');
    await mkdir(projectRoot, { recursive: true });
    await mkdir(join(stdlibRoot, 'fmt'), { recursive: true });
    const stdFile = join(stdlibRoot, 'fmt', 'print #1.go');
    await writeFile(stdFile, 'package fmt\n// stdlib\n', 'utf8');

    const lsp = createLspManager({
      resolveProjectRoot: (id) => (id === 'proj-1' ? projectRoot : null),
      adapters: [],
    });
    lsp.registerExternalReadRoots('proj-1', [stdlibRoot]);

    const lspRoute = createLspRoutes({
      lsp,
      resolveProjectRoot: (id) => (id === 'proj-1' ? projectRoot : null),
      isShuttingDown: () => false,
    });

    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const parts = url.pathname.split('/').filter(Boolean);
        const handled = await lspRoute({
          req,
          res,
          url,
          parts,
          method: req.method ?? 'GET',
        });
        if (!handled) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ passthrough: true }));
        }
      } catch (err: unknown) {
        const status =
          typeof err === 'object' && err !== null && 'status' in err
            ? Number((err as { status: number }).status)
            : 500;
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code: string }).code)
            : 'INTERNAL';
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { code } }));
      }
    });

    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    try {
      const virtualPath = encodeExternalVirtualPath(stdFile);
      // With sessionId present (e.g. worktree/sideChat), MUST still succeed by validating projectId!
      const resOk = await fetch(
        `${base}/api/projects/proj-1/file?path=${encodeURIComponent(virtualPath)}&sessionId=sess-worktree-123`,
      );
      assert.equal(resOk.status, 200);
      const bodyOk = (await resOk.json()) as {
        path: string;
        text: string;
        mtimeMs: number;
        readOnly: boolean;
      };
      assert.equal(bodyOk.path, virtualPath);
      assert.equal(bodyOk.readOnly, true);
      assert.equal(bodyOk.mtimeMs, 0);
      assert.match(bodyOk.text, /package fmt/);

      // Normal workspace file passes through untouched to projectRoute
      const resPass = await fetch(`${base}/api/projects/proj-1/file?path=src%2Fmain.go`);
      assert.equal(resPass.status, 200);
      assert.deepEqual(await resPass.json(), { passthrough: true });

      // Saving @external/ via PUT /api/projects/:id/files/content returns 403 PATH_DENIED
      const resPut = await fetch(`${base}/api/projects/proj-1/files/content`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: virtualPath, content: 'hack' }),
      });
      assert.equal(resPut.status, 403);
      const putErr = (await resPut.json()) as { error: { code: string } };
      assert.equal(putErr.error.code, 'PATH_DENIED');
    } finally {
      server.close();
      await lsp.disposeAll();
    }
  });
});

test('T5.4: createStdioLspClient honors spec.initializeTimeoutMs during slow initialize handshake', async () => {
  await withTempDir(async (dir) => {
    const slowServerPath = join(dir, 'slow-init-lsp.mjs');
    const configLogPath = join(dir, 'config-log.json');
    await writeFile(
      slowServerPath,
      [
        "import { writeFileSync } from 'node:fs';",
        'let buf = Buffer.alloc(0);',
        'function send(msg) {',
        "  const body = Buffer.from(JSON.stringify(msg), 'utf8');",
        '  process.stdout.write(`Content-Length: ${body.length}\\r\\n\\r\\n`);',
        '  process.stdout.write(body);',
        '}',
        "process.stdin.on('data', (chunk) => {",
        '  buf = Buffer.concat([buf, chunk]);',
        '  while (true) {',
        "    const headerEnd = buf.indexOf('\\r\\n\\r\\n');",
        '    if (headerEnd === -1) break;',
        "    const header = buf.subarray(0, headerEnd).toString('utf8');",
        '    const match = /Content-Length:\\s*(\\d+)/i.exec(header);',
        '    if (!match) break;',
        '    const len = Number(match[1]);',
        '    const total = headerEnd + 4 + len;',
        '    if (buf.length < total) break;',
        "    const msg = JSON.parse(buf.subarray(headerEnd + 4, total).toString('utf8'));",
        '    buf = buf.subarray(total);',
        "    if (msg.method === 'initialize') {",
        '      setTimeout(() => send({ jsonrpc: "2.0", id: msg.id, result: { capabilities: {} } }), 250);',
        "    } else if (msg.method === 'workspace/didChangeConfiguration') {",
        `      writeFileSync(${JSON.stringify(configLogPath)}, JSON.stringify(msg.params));`,
        "    } else if (msg.method === 'shutdown') {",
        '      send({ jsonrpc: "2.0", id: msg.id, result: null });',
        "    } else if (msg.method === 'exit') {",
        '      process.exit(0);',
        '    }',
        '  }',
        '});',
      ].join('\n'),
      'utf8',
    );

    // 1. Short initializeTimeoutMs (80ms) times out on a 250ms handshake
    await assert.rejects(
      () =>
        createStdioLspClient({
          spec: {
            serverId: 'slow-init',
            backend: 'stdio',
            languageIds: ['java'],
            root: dir,
            command: process.execPath,
            args: [slowServerPath],
            initializeTimeoutMs: 80,
          },
          projectId: 'p-init',
          projectRoot: dir,
          onDiagnostics: () => undefined,
          onBroken: () => undefined,
        }),
      /LSP 初始化失败/,
    );

    // 2. Generous initializeTimeoutMs (2000ms) succeeds
    const client = await createStdioLspClient({
      spec: {
        serverId: 'slow-init',
        backend: 'stdio',
        languageIds: ['java'],
        root: dir,
        command: process.execPath,
        args: [slowServerPath],
        initializeTimeoutMs: 2_000,
      },
      projectId: 'p-init',
      projectRoot: dir,
      onDiagnostics: () => undefined,
      onBroken: () => undefined,
    });
    assert.equal(client.state, 'ready');
    client.updateConfiguration?.({ gopls: { staticcheck: true } });
    // Wait briefly for stdio notification delivery
    let received: { settings?: { gopls?: { staticcheck?: boolean } } } | null = null;
    for (let i = 0; i < 20; i += 1) {
      try {
        const raw = await import('node:fs/promises').then((m) => m.readFile(configLogPath, 'utf8'));
        received = JSON.parse(raw) as { settings?: { gopls?: { staticcheck?: boolean } } };
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    assert.equal(received?.settings?.gopls?.staticcheck, true);
    await client.dispose();
  });
});
