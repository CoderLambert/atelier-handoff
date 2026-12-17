/**
 * @file 提供 Tier 2 受信宿主扩展专属静态资产只读路由（/api/plugins/:pluginId/trusted-assets/:versionKey/*）。
 * @implementation 位于 /api/ 命名空间下天然继承 Desktop Pairing 与非不透明同源校验；每次响应前执行四重运行期门禁（总开关、trustLevel、启用态、64-hex 摘要严格匹配）与 realpath/lstat 防逃逸校验。
 * @updated 2026-12-17T13:05:00+08:00
 */
import { lstat, readFile, realpath } from 'node:fs/promises';
import { basename, extname, join, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import type { PluginLifecycleService } from '#server/modules/plugins/index.js';
import type { RouteHandler } from '../types.js';

const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;

const MIME_BY_EXT: Readonly<Record<string, string>> = {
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

export function createTrustedPluginAssetRoute(lifecycle: PluginLifecycleService): RouteHandler {
  return async ({ res, url, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'plugins' || parts[3] !== 'trusted-assets') {
      return false;
    }
    if (method !== 'GET' && method !== 'HEAD') {
      throw new AppError('METHOD_NOT_ALLOWED', '受信宿主插件资产仅支持只读访问。', 405);
    }
    if (parts.length < 6) {
      throw new AppError('NOT_FOUND', '受信宿主插件资产路径无效。', 404);
    }

    const pluginId = parts[2] ?? '';
    const versionKey = parts[4] ?? '';
    const relSegments = parts.slice(5);
    if (
      relSegments.some(
        (seg) => !seg || seg === '.' || seg === '..' || seg.includes('/') || seg.includes('\\'),
      )
    ) {
      throw new AppError('PLUGIN_ASSET_FORBIDDEN', '拒绝越界受信插件资源路径。', 403);
    }

    // Gate 1: Global allowTrustedHostPlugins switch must be enabled.
    const preferences = lifecycle.readPreferences();
    if (!preferences.allowTrustedHostPlugins) {
      throw new AppError(
        'PLUGIN_TRUST_REQUIRED',
        '受信宿主扩展总开关已关闭，禁止加载 Tier 2 插件资产。',
        403,
      );
    }

    // Gate 2: Installed record must exist and be trustLevel === 'trusted-host'.
    const record = lifecycle.getInstalledRecord(pluginId);
    if (!record) {
      throw new AppError('PLUGIN_NOT_FOUND', '未找到已安装的受信宿主插件。', 404);
    }
    if (record.trustLevel !== 'trusted-host') {
      throw new AppError(
        'PLUGIN_ASSET_FORBIDDEN',
        '非受信宿主插件不得通过 trusted-assets 路由加载。',
        403,
      );
    }

    // Gate 3: Non-empty 64-hex packageDigest must strictly match trustedApprovedDigest.
    if (
      !DIGEST_64_HEX.test(record.packageDigest) ||
      record.trustedApprovedDigest !== record.packageDigest
    ) {
      throw new AppError(
        'PLUGIN_TRUST_REQUIRED',
        '受信宿主插件摘要未经批准或已失效，请重新审核确认。',
        403,
      );
    }

    // Gate 4: Plugin must be enabled globally or for the requested projectId.
    const projectId = url.searchParams.get('projectId') || undefined;
    if (!lifecycle.isEnabled(pluginId, projectId)) {
      throw new AppError('PLUGIN_DISABLED', '该受信宿主插件当前处于停用状态。', 403);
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
    try {
      realRoot = await realpath(record.installDir);
      const candidatePath = join(realRoot, ...relSegments);
      const linkStat = await lstat(candidatePath);
      if (linkStat.isSymbolicLink() || !linkStat.isFile()) {
        throw new AppError('PLUGIN_ASSET_FORBIDDEN', '插件资源禁止访问符号链接或非常规文件。', 403);
      }
      realCandidate = await realpath(candidatePath);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('NOT_FOUND', '找不到请求的受信插件资源文件。', 404);
    }

    if (realCandidate !== realRoot && !realCandidate.startsWith(`${realRoot}${sep}`)) {
      throw new AppError('PLUGIN_ASSET_FORBIDDEN', '插件资源路径超出已安装根目录。', 403);
    }

    const contentType =
      MIME_BY_EXT[extname(realCandidate).toLowerCase()] ?? 'application/octet-stream';
    const content = method === 'GET' ? await readFile(realCandidate) : undefined;

    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', contentType);
    res.writeHead(200);
    res.end(content);
    return true;
  };
}
