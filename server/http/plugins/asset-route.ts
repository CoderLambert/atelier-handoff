/**
 * @file 提供受控外部插件静态资源只读路由（/plugin-assets/:pluginId/:versionKey/*）。
 * @implementation 每次读取前校验已安装记录（明确拒绝 trusted-host 插件防跨轨泄露）、启用态、版本号匹配、realpath 根目录归属与 O_NOFOLLOW/maxBytes 原子读取；严格校验 Host 与 x-forwarded-proto 构造 CSP 防注入，显式返回支持 Origin: null 下 ESM/字体加载的 CORS 头且禁止凭据透传。
 * @updated 2026-12-29T08:45:00-08:00
 */
import type { IncomingMessage } from 'node:http';
import { basename, extname, join, sep } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import {
  readRegularFileNoFollowWithMode,
  resolveRealPath,
  statFileEntry,
} from '#server/infra/platform/fs-safe.js';
import type { PluginLifecycleService } from '#server/modules/plugins/index.js';
import type { RouteHandler } from '../types.js';
import { injectPluginShellRuntimeHtml } from './shell-runtime-inject.js';

export const MAX_EXTERNAL_ASSET_BYTES = 16 * 1024 * 1024;

// RFC 3986 hostname[:port], IPv4[:port], or bracketed IPv6 [hex:...][:port] — no whitespace, semicolons, quotes, CRLF, or path chars.
const HOSTNAME_OR_IPV4_RE =
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)(?::(\d{1,5}))?$/u;
const BRACKETED_IPV6_RE = /^\[([0-9a-fA-F:.]+)\](?::(\d{1,5}))?$/u;

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

function isValidPort(portStr: string | undefined): boolean {
  if (portStr === undefined) return true;
  const port = Number(portStr);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function parseValidatedHostHeader(rawHost: string | undefined): string {
  if (rawHost === undefined) return '127.0.0.1';
  if (!rawHost) {
    throw new AppError('INVALID_HOST_HEADER', '请求 Host 头格式非法。', 400);
  }
  const hostnameMatch = HOSTNAME_OR_IPV4_RE.exec(rawHost);
  if (hostnameMatch && isValidPort(hostnameMatch[1])) {
    return rawHost;
  }
  const ipv6Match = BRACKETED_IPV6_RE.exec(rawHost);
  if (ipv6Match && isValidPort(ipv6Match[2])) {
    return rawHost;
  }
  throw new AppError('INVALID_HOST_HEADER', '请求 Host 头格式非法。', 400);
}

function resolveRequestProtocol(
  req: Pick<IncomingMessage, 'headers' | 'socket'>,
): 'http' | 'https' {
  const forwarded = req.headers['x-forwarded-proto'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof raw === 'string') {
    const first = raw.split(',')[0]?.trim().toLowerCase();
    if (first === 'http' || first === 'https') {
      return first;
    }
  }
  const socket: object | undefined = req.socket;
  const encrypted =
    socket !== undefined &&
    'encrypted' in socket &&
    (socket as { encrypted?: unknown }).encrypted === true;
  return encrypted ? 'https' : 'http';
}

function buildSandboxCsp(options: {
  assetOriginPrefix: string;
  allowNetwork: boolean;
  networkAllowlist?: readonly string[];
}): string {
  const { assetOriginPrefix, allowNetwork, networkAllowlist } = options;
  const connectSources =
    allowNetwork && networkAllowlist && networkAllowlist.length > 0
      ? networkAllowlist.join(' ')
      : "'none'";
  return [
    "default-src 'none'",
    `script-src ${assetOriginPrefix} 'unsafe-inline'`,
    `style-src ${assetOriginPrefix} 'unsafe-inline'`,
    `img-src ${assetOriginPrefix} data: blob:`,
    `font-src ${assetOriginPrefix} data:`,
    `connect-src ${connectSources}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ');
}

export function createExternalPluginAssetRoute(lifecycle: PluginLifecycleService): RouteHandler {
  return async ({ req, res, parts, method }) => {
    if (parts[0] !== 'plugin-assets') return false;
    if (method === 'OPTIONS') {
      res.removeHeader('X-Frame-Options');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.writeHead(204);
      res.end();
      return true;
    }
    if (method !== 'GET' && method !== 'HEAD') {
      throw new AppError('METHOD_NOT_ALLOWED', '插件静态资源仅支持只读访问。', 405);
    }
    if (parts.length < 4) {
      throw new AppError('NOT_FOUND', '插件资源路径无效。', 404);
    }

    const pluginId = parts[1] ?? '';
    const versionKey = parts[2] ?? '';
    const relSegments = parts.slice(3);
    if (
      relSegments.some(
        (seg) => !seg || seg === '.' || seg === '..' || seg.includes('/') || seg.includes('\\'),
      )
    ) {
      throw new AppError('PLUGIN_ASSET_FORBIDDEN', '拒绝越界插件资源路径。', 403);
    }

    const host = parseValidatedHostHeader(req.headers.host);
    const protocol = resolveRequestProtocol(req);

    const record = lifecycle.getInstalledRecord(pluginId);
    if (!record) {
      throw new AppError('PLUGIN_NOT_FOUND', '未找到已安装的外部插件。', 404);
    }
    if (record.trustLevel === 'trusted-host') {
      throw new AppError(
        'PLUGIN_ASSET_FORBIDDEN',
        '受信宿主插件禁止通过公共 /plugin-assets 路由读取。',
        403,
      );
    }

    // /plugin-assets is a global versioned static-asset route without a projectId parameter;
    // allow when enabled globally or in at least one project override (matching trusted-asset-route).
    const preferences = lifecycle.readPreferences();
    const isEnabledAnyScope =
      lifecycle.isEnabled(pluginId, undefined) ||
      Object.keys(preferences.byProject).some((pid) => lifecycle.isEnabled(pluginId, pid));
    if (!isEnabledAnyScope) {
      throw new AppError('PLUGIN_DISABLED', '该外部插件当前处于停用状态。', 403);
    }

    const validVersionKey =
      basename(record.installDir) === versionKey ||
      (record.source.kind === 'local' && versionKey === 'local');
    if (!validVersionKey) {
      throw new AppError(
        'PLUGIN_ASSET_VERSION_MISMATCH',
        '插件资源版本与当前安装版本不匹配。',
        404,
      );
    }

    let realRoot: string;
    let realCandidate: string;
    let content: Buffer | undefined;
    try {
      realRoot = await resolveRealPath(record.installDir);
      const candidatePath = join(realRoot, ...relSegments);
      const linkStat = await statFileEntry(candidatePath);
      if (linkStat.isSymbolicLink() || !linkStat.isFile()) {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', '插件资源禁止访问符号链接或非常规文件。', 403);
      }
      realCandidate = await resolveRealPath(candidatePath);
      if (realCandidate !== realRoot && !realCandidate.startsWith(`${realRoot}${sep}`)) {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', '插件资源路径超出已安装根目录。', 403);
      }

      content = await readRegularFileNoFollowWithMode(realCandidate, {
        maxBytes: MAX_EXTERNAL_ASSET_BYTES,
        includeContent: method === 'GET',
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      const code = isErrnoException(error) ? error.code : undefined;
      if (code === 'EFBIG') {
        throw new AppError(
          'PLUGIN_ASSET_TOO_LARGE',
          `插件资源文件超过 ${String(MAX_EXTERNAL_ASSET_BYTES)} 字节大小上限。`,
          413,
        );
      }
      if (code === 'ELOOP' || code === 'EINVAL' || code === 'EACCES' || code === 'EPERM') {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', '拒绝访问符号链接或无权限的插件资源。', 403);
      }
      throw new AppError('NOT_FOUND', '找不到请求的插件资源文件。', 404);
    }

    const assetOriginPrefix = `${protocol}://${host}/plugin-assets/${encodeURIComponent(pluginId)}/${encodeURIComponent(versionKey)}/`;
    const csp = buildSandboxCsp({
      assetOriginPrefix,
      allowNetwork: record.grantedPermissions.includes('network'),
      networkAllowlist: record.manifest.networkAllowlist,
    });

    const contentType =
      MIME_BY_EXT[extname(realCandidate).toLowerCase()] ?? 'application/octet-stream';

    // Sandboxed iframes without allow-same-origin send Origin: null for ESM/fonts;
    // explicitly set ACAO: * + CORP: cross-origin and NEVER send Access-Control-Allow-Credentials.
    res.removeHeader('X-Frame-Options');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', contentType);
    res.writeHead(200);
    if (content) {
      const normalizedRelPath = relSegments.join('/');
      const normalizedEntry = record.manifest.uiEntry.replace(/^\.?\//u, '');
      const isEntryHtml =
        method === 'GET' &&
        extname(realCandidate).toLowerCase() === '.html' &&
        normalizedRelPath === normalizedEntry;
      res.end(isEntryHtml ? injectPluginShellRuntimeHtml(content.toString('utf8')) : content);
    } else {
      res.end();
    }
    return true;
  };
}
