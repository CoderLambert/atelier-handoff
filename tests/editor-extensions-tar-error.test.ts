/**
 * @file 回归测试 .tar.xz 流式解压错误处理、工单 start 路由请求体校验及官方示例插件默认分支 URL。
 * @implementation 使用真实 xz 进程与内存 HTTP 请求流验证损坏/截断归档抛错、畸形/超限 JSON 返回 400/413/415 及主分支链接。
 * @updated 2026-12-25T11:30:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { AppError } from '#shared/errors.js';
import { createTicketRoutes } from '#server/http/tickets/routes.js';
import { extractTarXzStream } from '#server/modules/editor-extensions/tar-stream.js';
import type { TicketService } from '#server/modules/tickets/index.js';

function createTarBuffer(entries: Array<{ name: string; content: string }>): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const contentBuf = Buffer.from(entry.content, 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(entry.name, 0, Math.min(entry.name.length, 100), 'utf8');
    header.write('0000644\0', 100, 8, 'utf8');
    header.write('0000000\0', 108, 8, 'utf8');
    header.write('0000000\0', 116, 8, 'utf8');
    header.write(`${contentBuf.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'utf8');
    header.write('00000000000\0', 136, 12, 'utf8');
    header.fill(0x20, 148, 156);
    header[156] = 0x30; // '0' regular file
    header.write('ustar\0', 257, 6, 'utf8');
    header.write('00', 263, 2, 'utf8');
    let checksum = 0;
    for (let i = 0; i < 512; i += 1) checksum += header[i] ?? 0;
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'utf8');
    blocks.push(header);
    blocks.push(contentBuf);
    const pad = (512 - (contentBuf.length % 512)) % 512;
    if (pad > 0) blocks.push(Buffer.alloc(pad, 0));
  }
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

function compressWithXz(data: Buffer): Buffer {
  return execFileSync('xz', ['-c'], { input: data });
}

function makeIncomingRequest(
  chunks: Array<string | Buffer>,
  headers: Record<string, string> = {},
): IncomingMessage {
  const stream = Readable.from(chunks) as unknown as IncomingMessage;
  stream.headers = headers;
  return stream;
}

function makeMockResponse(): {
  res: ServerResponse;
  statusCode: () => number;
  bodyText: () => string;
} {
  let code = 200;
  let bodyText = '';
  const res = {
    writeHead(status: number) {
      code = status;
      return this;
    },
    end(payload?: string) {
      if (payload) bodyText += payload;
      return this;
    },
  } as unknown as ServerResponse;
  return {
    res,
    statusCode: () => code,
    bodyText: () => bodyText,
  };
}

function makeStubTicketService(onStart: (id: string, input: unknown) => void): TicketService {
  return {
    list: () => [],
    attentionCount: () => 0,
    create: async () => {
      throw new Error('unused');
    },
    get: () => {
      throw new Error('unused');
    },
    update: () => {
      throw new Error('unused');
    },
    start: async (id: string, input: unknown) => {
      onStart(id, input);
      return { id } as Awaited<ReturnType<TicketService['start']>>;
    },
    confirmPlan: async () => {
      throw new Error('unused');
    },
    skipPlan: async () => {
      throw new Error('unused');
    },
    runReview: async () => {
      throw new Error('unused');
    },
    requestFix: async () => {
      throw new Error('unused');
    },
    accept: async () => {
      throw new Error('unused');
    },
    cleanupWorktree: async () => {
      throw new Error('unused');
    },
    cancel: async () => {
      throw new Error('unused');
    },
    restore: () => {
      throw new Error('unused');
    },
  } as unknown as TicketService;
}

test('extractTarXzStream extracts valid .tar.xz archive cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-xz-valid-'));
  try {
    const archivePath = join(dir, 'valid.tar.xz');
    const outDir = join(dir, 'out');
    const tarBuf = createTarBuffer([{ name: 'pkg/hello.txt', content: 'hello-xz' }]);
    writeFileSync(archivePath, compressWithXz(tarBuf));

    const count = await extractTarXzStream(archivePath, outDir, 1, 1024 * 1024);
    assert.equal(count, 1);
    assert.equal(readFileSync(join(outDir, 'hello.txt'), 'utf8'), 'hello-xz');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extractTarXzStream throws AppError on corrupt .tar.xz archive instead of silently succeeding', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-xz-corrupt-'));
  try {
    const archivePath = join(dir, 'corrupt.tar.xz');
    const outDir = join(dir, 'out');
    writeFileSync(archivePath, Buffer.from('not-a-valid-xz-archive-stream'));

    await assert.rejects(
      () => extractTarXzStream(archivePath, outDir, 0, 1024 * 1024),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'INVALID_INPUT');
        assert.match(error.message, /xz 解压 \.tar\.xz 归档失败/u);
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extractTarXzStream throws AppError when .xz stream footer is corrupted after tar entries', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-xz-footer-'));
  try {
    const archivePath = join(dir, 'corrupt-footer.tar.xz');
    const outDir = join(dir, 'out');
    const tarBuf = createTarBuffer([{ name: 'a.txt', content: 'payload' }]);
    const compressed = compressWithXz(tarBuf);
    // Corrupt the last 4 bytes (.xz stream footer / magic) while keeping tar stream intact
    const mutated = Buffer.from(compressed);
    mutated[mutated.length - 1] = (mutated[mutated.length - 1] ?? 0) ^ 0xff;
    mutated[mutated.length - 2] = (mutated[mutated.length - 2] ?? 0) ^ 0xff;
    writeFileSync(archivePath, mutated);

    await assert.rejects(
      () => extractTarXzStream(archivePath, outDir, 0, 1024 * 1024),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'INVALID_INPUT');
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extractTarXzStream throws AppError when .tar.xz archive is truncated mid-entry', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-xz-trunc-'));
  try {
    const archivePath = join(dir, 'truncated.tar.xz');
    const outDir = join(dir, 'out');
    const tarBuf = createTarBuffer([{ name: 'doc.txt', content: 'hello-world-'.repeat(64) }]);
    const compressed = compressWithXz(tarBuf);
    writeFileSync(archivePath, compressed.subarray(0, Math.floor(compressed.length / 2)));

    await assert.rejects(
      () => extractTarXzStream(archivePath, outDir, 0, 1024 * 1024),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'INVALID_INPUT');
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extractTarXzStream enforces maxExtractedBytes and throws FILE_TOO_LARGE', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-xz-limit-'));
  try {
    const archivePath = join(dir, 'large.tar.xz');
    const outDir = join(dir, 'out');
    const tarBuf = createTarBuffer([{ name: 'big.txt', content: 'x'.repeat(2048) }]);
    writeFileSync(archivePath, compressWithXz(tarBuf));

    await assert.rejects(
      () => extractTarXzStream(archivePath, outDir, 0, 128),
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

test('POST /api/tickets/:id/start accepts empty body without Content-Type and defaults to {}', async () => {
  let received: unknown;
  const routes = createTicketRoutes(
    makeStubTicketService((_id, input) => {
      received = input;
    }),
  );
  const { res, statusCode } = makeMockResponse();
  const handled = await routes({
    req: makeIncomingRequest([]),
    res,
    url: new URL('http://127.0.0.1/api/tickets/t-1/start'),
    parts: ['api', 'tickets', 't-1', 'start'],
    method: 'POST',
  });

  assert.equal(handled, true);
  assert.equal(statusCode(), 200);
  assert.deepEqual(received, {});
});

test('POST /api/tickets/:id/start accepts empty body with application/json Content-Type', async () => {
  let received: unknown;
  const routes = createTicketRoutes(
    makeStubTicketService((_id, input) => {
      received = input;
    }),
  );
  const { res, statusCode } = makeMockResponse();
  const handled = await routes({
    req: makeIncomingRequest([], { 'content-type': 'application/json' }),
    res,
    url: new URL('http://127.0.0.1/api/tickets/t-1/start'),
    parts: ['api', 'tickets', 't-1', 'start'],
    method: 'POST',
  });

  assert.equal(handled, true);
  assert.equal(statusCode(), 200);
  assert.deepEqual(received, {});
});

test('POST /api/tickets/:id/start accepts valid JSON body', async () => {
  let received: unknown;
  const routes = createTicketRoutes(
    makeStubTicketService((_id, input) => {
      received = input;
    }),
  );
  const { res, statusCode } = makeMockResponse();
  const handled = await routes({
    req: makeIncomingRequest([JSON.stringify({ model: 'claude-sonnet-4-5' })], {
      'content-type': 'application/json',
    }),
    res,
    url: new URL('http://127.0.0.1/api/tickets/t-1/start'),
    parts: ['api', 'tickets', 't-1', 'start'],
    method: 'POST',
  });

  assert.equal(handled, true);
  assert.equal(statusCode(), 200);
  assert.deepEqual(received, { model: 'claude-sonnet-4-5' });
});

test('POST /api/tickets/:id/start rejects malformed JSON with 400 AppError instead of swallowing', async () => {
  let called = false;
  const routes = createTicketRoutes(
    makeStubTicketService(() => {
      called = true;
    }),
  );
  const { res } = makeMockResponse();

  await assert.rejects(
    async () =>
      routes({
        req: makeIncomingRequest(['{bad-json'], {
          'content-type': 'application/json',
        }),
        res,
        url: new URL('http://127.0.0.1/api/tickets/t-1/start'),
        parts: ['api', 'tickets', 't-1', 'start'],
        method: 'POST',
      }),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, 'INVALID_INPUT');
      assert.equal(error.status, 400);
      return true;
    },
  );
  assert.equal(called, false);
});

test('POST /api/tickets/:id/start rejects oversized JSON body with 413 AppError', async () => {
  let called = false;
  const routes = createTicketRoutes(
    makeStubTicketService(() => {
      called = true;
    }),
  );
  const { res } = makeMockResponse();
  const hugePayload = `{"data":"${'a'.repeat(1_600_000)}"}`;

  await assert.rejects(
    async () =>
      routes({
        req: makeIncomingRequest([hugePayload], {
          'content-type': 'application/json',
        }),
        res,
        url: new URL('http://127.0.0.1/api/tickets/t-1/start'),
        parts: ['api', 'tickets', 't-1', 'start'],
        method: 'POST',
      }),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, 'UPLOAD_TOO_LARGE');
      assert.equal(error.status, 413);
      return true;
    },
  );
  assert.equal(called, false);
});

test('POST /api/tickets/:id/start rejects non-empty body with non-JSON Content-Type (415)', async () => {
  let called = false;
  const routes = createTicketRoutes(
    makeStubTicketService(() => {
      called = true;
    }),
  );
  const { res } = makeMockResponse();

  await assert.rejects(
    async () =>
      routes({
        req: makeIncomingRequest(['plain-text-payload'], {
          'content-type': 'text/plain',
        }),
        res,
        url: new URL('http://127.0.0.1/api/tickets/t-1/start'),
        parts: ['api', 'tickets', 't-1', 'start'],
        method: 'POST',
      }),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, 'INVALID_INPUT');
      assert.equal(error.status, 415);
      return true;
    },
  );
  assert.equal(called, false);
});

test('external-plugin-manager OFFICIAL_REPO_BASE targets main branch instead of stale feature branch', () => {
  const sourcePath = resolve(
    process.cwd(),
    'frontend/src/features/inspector/settings/plugins/external-plugin-manager.tsx',
  );
  const content = readFileSync(sourcePath, 'utf8');
  assert.doesNotMatch(content, /feat\/workbench-plugin-system/u);
  assert.match(
    content,
    /https:\/\/github\.com\/CoderLambert\/atelier-handoff\/tree\/main\/examples\/plugins/u,
  );
});

test('extractTarXzStream enforces maxExtractedBytes on trailing .xz data after tar EOF', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-tar-xz-trailing-'));
  try {
    const validTar = createTarBuffer([{ name: 'pkg/ok.txt', content: 'ok' }]);
    const trailingBomb = Buffer.alloc(64 * 1024, 0x41);
    const archivePath = join(dir, 'trailing-bomb.tar.xz');
    writeFileSync(archivePath, compressWithXz(Buffer.concat([validTar, trailingBomb])));
    const destDir = join(dir, 'out');
    await assert.rejects(
      () => extractTarXzStream(archivePath, destDir, 1, 4096),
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
