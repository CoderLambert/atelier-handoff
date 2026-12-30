/**
 * @file 验证前端 readProjectFileContent 支持 Accept: text/plain 零转义解析与 JSON 兼容回退。
 * @implementation 拦截全局 fetch 验证请求头与 text/plain 响应头解析（path/mtimeMs/byteSize/readOnly），并验证旧服务端返回 application/json 时的无缝回退。
 * @updated 2026-12-28T13:25:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readProjectFileContent } from '../lsp';

test('readProjectFileContent requests text/plain and parses metadata headers without JSON.parse', async () => {
  const originalFetch = globalThis.fetch;
  let capturedAccept: string | null = null;
  const rawCode = 'export const label = "你好\\n世界";\n';
  const expectedBytes = new TextEncoder().encode(rawCode).byteLength;

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    capturedAccept = headers.get('accept');
    return new Response(rawCode, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Atelier-Path': encodeURIComponent('src/a b/中文.ts'),
        'X-Atelier-Mtime-Ms': '1735420000123',
        'X-Atelier-Byte-Size': String(expectedBytes),
        'X-Atelier-Read-Only': '1',
      },
    });
  }) as typeof fetch;

  try {
    const res = await readProjectFileContent('proj-1', { path: 'src/a b/中文.ts' });
    assert.equal(capturedAccept, 'text/plain');
    assert.equal(res.path, 'src/a b/中文.ts');
    assert.equal(res.text, rawCode);
    assert.equal(res.mtimeMs, 1735420000123);
    assert.equal(res.byteSize, expectedBytes);
    assert.equal(res.readOnly, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('readProjectFileContent falls back seamlessly when server responds with application/json', async () => {
  const originalFetch = globalThis.fetch;
  const payload = {
    path: 'src/legacy.ts',
    text: 'export const legacy = 1;\n',
    mtimeMs: 1735420000999,
  };

  globalThis.fetch = (async () =>
    new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })) as typeof fetch;

  try {
    const res = await readProjectFileContent('proj-1', { path: 'src/legacy.ts' });
    assert.equal(res.path, payload.path);
    assert.equal(res.text, payload.text);
    assert.equal(res.mtimeMs, payload.mtimeMs);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('readProjectFileContent omits byteSize and falls back mtimeMs when plain headers are missing or empty', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('plain text without headers', {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Atelier-Byte-Size': '',
      },
    })) as typeof fetch;

  try {
    const result = await readProjectFileContent('proj-1', { path: 'src/minimal.ts' });
    assert.equal(result.path, 'src/minimal.ts');
    assert.equal(result.text, 'plain text without headers');
    assert.equal(
      result.byteSize,
      undefined,
      'empty/missing X-Atelier-Byte-Size must not coerce to 0',
    );
    assert.equal(result.mtimeMs, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
