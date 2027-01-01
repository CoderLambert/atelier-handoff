/**
 * @file 提供受控外部插件静态资源只读路由（/plugin-assets/:pluginId/:versionKey/*）。
 * @implementation Checks installation, enablement, version and safe paths; verifies original editor bytes and applies their scoped frame policy.
 * @updated 2027-01-01T16:51:18+08:00
 */
import type { IncomingMessage } from 'node:http';
import { basename, extname, join, sep } from 'node:path';
import { reviewedOrcaEditor } from '#shared/plugins/orca-editors.js';
import { injectOrcaEditorFrame, orcaEditorCsp } from './orca-editor-asset.js';
import { orcaPackages } from '#shared/plugins/orca-catalog.js';
import { AppError, isErrnoException } from '#shared/errors.js';
import {
  readRegularFileNoFollowWithMode,
  resolveRealPath,
  statFileEntry,
} from '#server/infra/platform/fs-safe.js';
import { assertEditorAsset, type PluginLifecycleService } from '#server/modules/plugins/index.js';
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
    const preferences = lifecycle.readPreferences();
    const isTrusted = record.trustLevel === 'trusted-host';
    let projectId: string | undefined;
    let diskSegments = relSegments;
    if (isTrusted) {
      const scope = relSegments[1];
      if (
        !orcaPackages.some((item) => item.id === pluginId) ||
        record.source.kind !== 'local' ||
        relSegments[0] !== 'orca' ||
        !scope?.startsWith('@') ||
        !/^@[a-zA-Z0-9_-]{1,120}$/u.test(scope) ||
        relSegments.length < 3
      ) {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', '禁止公开读取受信插件宿主资源。', 403);
      }
      if (
        !preferences.allowTrustedHostPlugins ||
        !/^[a-f0-9]{64}$/u.test(record.packageDigest) ||
        record.trustedApprovedDigest !== record.packageDigest
      ) {
        throw new AppError('PLUGIN_TRUST_REQUIRED', 'Orca 扩展尚未获得当前摘要授权。', 403);
      }
      projectId = scope.slice(1);
      diskSegments = ['orca', ...relSegments.slice(2)];
      const diskPath = diskSegments.join('/');
      const suffix = extname(diskPath).toLowerCase();
      if (
        !Object.hasOwn(MIME_BY_EXT, suffix) ||
        (suffix === '.html' && diskPath !== 'orca/index.html') ||
        [record.manifest.serverEntry, record.manifest.uiBundle].some(
          (entry) => entry?.replace(/^\.\//u, '') === diskPath,
        )
      ) {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', '禁止公开读取此 Orca 资源。', 403);
      }
    }
    const enabled =
      projectId !== undefined
        ? lifecycle.isEnabled(pluginId, projectId)
        : lifecycle.isEnabled(pluginId, undefined) ||
          Object.keys(preferences.byProject).some((pid) => lifecycle.isEnabled(pluginId, pid));
    if (!enabled) {
      throw new AppError('PLUGIN_DISABLED', '该外部插件当前处于停用状态。', 403);
    }

    const validVersionKey = isTrusted
      ? versionKey === `local-${record.packageDigest.slice(0, 16)}`
      : basename(record.installDir) === versionKey ||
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
      const candidatePath = join(realRoot, ...diskSegments);
      const linkStat = await statFileEntry(candidatePath);
      if (linkStat.isSymbolicLink() || !linkStat.isFile()) {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', '插件资源禁止访问符号链接或非常规文件。', 403);
      }
      realCandidate = await resolveRealPath(candidatePath);
      if (
        (isTrusted && realCandidate !== candidatePath) ||
        (realCandidate !== realRoot && !realCandidate.startsWith(`${realRoot}${sep}`))
      ) {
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
    const scopePrefix = isTrusted ? `${assetOriginPrefix}orca/@${projectId}/` : assetOriginPrefix;
    const sandboxCsp = buildSandboxCsp({
      assetOriginPrefix: scopePrefix,
      allowNetwork: !isTrusted && record.grantedPermissions.includes('network'),
      networkAllowlist: record.manifest.networkAllowlist,
    });

    const derived =
      record.trustLevel === 'sandboxed' &&
      ((record.source.kind === 'local' && pluginId.startsWith('orca-generated.')) ||
        (record.source.kind === 'github' && record.source.orca));
    const editor = reviewedOrcaEditor(record);
    if (editor && content) assertEditorAsset(editor.kind, relSegments.join('/'), content);
    const csp = editor
      ? orcaEditorCsp(editor.kind, assetOriginPrefix)
      : derived
        ? "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'"
        : isTrusted
          ? `${sandboxCsp}; sandbox allow-scripts; frame-src 'none'; worker-src 'none'`
          : sandboxCsp;

    const contentType =
      editor?.kind === 'sqlite-browser' && extname(realCandidate) === '.wasm'
        ? 'application/wasm'
        : (MIME_BY_EXT[extname(realCandidate).toLowerCase()] ?? 'application/octet-stream');

    // Sandboxed iframes without allow-same-origin send Origin: null for ESM/fonts;
    // explicitly set ACAO: * + CORP: cross-origin and NEVER send Access-Control-Allow-Credentials.
    res.removeHeader('X-Frame-Options');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', contentType);
    let responseBody: Buffer | string | undefined = content;
    if (content) {
      const normalizedRelPath = relSegments.join('/');
      const normalizedEntry = record.manifest.uiEntry.replace(/^\.?\//u, '');
      const isEntryHtml =
        !isTrusted &&
        !derived &&
        method === 'GET' &&
        extname(realCandidate).toLowerCase() === '.html' &&
        normalizedRelPath === normalizedEntry;
      if (editor && normalizedRelPath === normalizedEntry) {
        responseBody = await injectOrcaEditorFrame(editor.kind, content.toString('utf8'), realRoot);
      } else if (isEntryHtml) responseBody = injectPluginShellRuntimeHtml(content.toString('utf8'));
    }
    res.writeHead(200);
    res.end(responseBody);
    return true;
  };
}
