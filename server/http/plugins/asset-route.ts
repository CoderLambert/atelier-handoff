/**
 * @file 提供受控外部插件静态资源只读路由（/plugin-assets/:pluginId/:versionKey/*）。
 * @implementation 每次读取前校验已安装记录（明确拒绝 trusted-host 插件防跨轨泄露）、版本号匹配与 realpath 根目录归属防软链逃逸；显式返回支持 Origin: null 下 ESM/字体加载的 CORS 头且禁止凭据透传，施加默认禁外联的严格 CSP。
 * @updated 2026-12-17T13:05:00+08:00
 */
import { lstat, readFile, realpath } from 'node:fs/promises';
import { basename, extname, join, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import type { PluginLifecycleService } from '#server/modules/plugins/index.js';
import type { RouteHandler } from '../types.js';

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

    const realRoot = await realpath(record.installDir);
    const candidatePath = join(realRoot, ...relSegments);

    let realCandidate: string;
    try {
      const linkStat = await lstat(candidatePath);
      if (linkStat.isSymbolicLink() || !linkStat.isFile()) {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', '插件资源禁止访问符号链接或非常规文件。', 403);
      }
      realCandidate = await realpath(candidatePath);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('NOT_FOUND', '找不到请求的插件资源文件。', 404);
    }

    if (realCandidate !== realRoot && !realCandidate.startsWith(`${realRoot}${sep}`)) {
      throw new AppError('PLUGIN_ASSET_FORBIDDEN', '插件资源路径超出已安装根目录。', 403);
    }

    const host = req.headers.host ?? '127.0.0.1';
    const assetOriginPrefix = `http://${host}/plugin-assets/${encodeURIComponent(pluginId)}/${encodeURIComponent(versionKey)}/`;
    const csp = buildSandboxCsp({
      assetOriginPrefix,
      allowNetwork: record.grantedPermissions.includes('network'),
      networkAllowlist: record.manifest.networkAllowlist,
    });

    const contentType =
      MIME_BY_EXT[extname(realCandidate).toLowerCase()] ?? 'application/octet-stream';
    const content = method === 'GET' ? await readFile(realCandidate) : undefined;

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
    if (content) res.end(content);
    else res.end();
    return true;
  };
}
