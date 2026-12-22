/**
 * @file 提供工作台 renderer 入口和打包静态资源。
 * @implementation 按资源白名单读取静态文件（含 woff2/woff/ttf/otf 图标与排版字体），并为受信工作台页面设置严格内容安全策略（对静态 importmap 使用精确 sha256 哈希，不开放 unsafe-inline）。
 * @updated 2026-12-22T12:51:00-08:00
 */
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { extname, isAbsolute, join, relative } from 'node:path';
import type { ServerResponse } from 'node:http';
import { AppError, isErrnoException } from '#shared/errors.js';

export const PLUGIN_IMPORT_MAP_CANONICAL_JSON =
  '{"imports":{"react":"/api/plugins/runtime-shims/react.mjs","react-dom":"/api/plugins/runtime-shims/react-dom.mjs","react/jsx-runtime":"/api/plugins/runtime-shims/jsx-runtime.mjs","react/jsx-dev-runtime":"/api/plugins/runtime-shims/jsx-dev-runtime.mjs"}}';

const IMPORT_MAP_TAG_RE =
  /<script\s+(?:[^>]*?\s+)?type=(?:["']importmap["']|importmap)(?:\s[^>]*)?>([\s\S]*?)<\/script>/iu;

export function resolveImportMapCspHash(htmlText?: string): string {
  const matchedBody = htmlText ? IMPORT_MAP_TAG_RE.exec(htmlText)?.[1] : undefined;
  const payload = (matchedBody ?? PLUGIN_IMPORT_MAP_CANONICAL_JSON).replace(/\r\n?/gu, '\n');
  const digest = createHash('sha256').update(payload, 'utf8').digest('base64');
  return `'sha256-${digest}'`;
}

export function buildClientCsp(importMapHash?: string): string {
  const scriptSrc = importMapHash ? `script-src 'self' ${importMapHash}` : "script-src 'self'";
  return `default-src 'self'; ${scriptSrc}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'`;
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};
const prototypeFiles = new Map([
  ['/prototype/', 'index.html'],
  ['/prototype/index.html', 'index.html'],
  ['/prototype/app.js', 'app.js'],
  ['/prototype/styles.css', 'styles.css'],
]);

export async function serveClient(
  root: string,
  pathname: string,
  method: string,
  response: ServerResponse,
) {
  const index = pathname === '/' || pathname === '/index.html';
  const prototype = prototypeFiles.get(pathname);
  const asset = /^\/assets\/([a-zA-Z0-9_.-]+-[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9]+)$/.exec(pathname)?.[1];
  const worker = pathname === '/vendor/pdfjs/pdf.worker.min.mjs' ? pathname.slice(1) : undefined;
  const favicon = pathname === '/favicon.svg' ? 'favicon.svg' : undefined;
  const filename = index ? 'index.html' : (prototype ?? asset ?? worker ?? favicon);
  const mime = filename ? contentTypes[extname(filename)] : undefined;
  if (!filename || !mime || (method !== 'GET' && method !== 'HEAD'))
    throw new AppError('NOT_FOUND', '页面不存在。', 404);
  const folder = prototype ? join(root, 'prototype') : join(root, 'dist/client');
  const file = asset ? join(folder, 'assets', filename) : join(folder, filename);
  let data: Buffer;
  try {
    const path = relative(await realpath(folder), await realpath(file));
    const expected = asset ? join('assets', filename) : filename;
    if (isAbsolute(path) || path !== expected) throw new AppError('NOT_FOUND', '页面不存在。', 404);
    data = await readFile(file);
  } catch (error) {
    if ((isErrnoException(error) ? error.code : undefined) !== 'ENOENT') throw error;
    if (index)
      throw new AppError('CLIENT_NOT_BUILT', '前端构建尚未生成，请运行 npm run build。', 503);
    throw new AppError('NOT_FOUND', '页面不存在。', 404);
  }
  const csp = index
    ? buildClientCsp(resolveImportMapCspHash(data.toString('utf8')))
    : buildClientCsp();
  response.writeHead(200, {
    'Content-Security-Policy': csp,
    'Content-Type': mime,
    'Content-Length': data.length,
    'Cache-Control': asset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  response.end(method === 'HEAD' ? undefined : data);
}
