/**
 * @file 提供工作台插件偏好设置、通用 PluginStorage、外部插件生命周期以及 Tier 2 运行时桥接与受信资产的 HTTP 路由。
 * @implementation 校验关停状态与 Zod 入参，委托 PluginLifecycleService、PluginStorageService 与 ExternalPluginInstallerService 执行权威门控与持久化，并挂载 runtime-shims 与 trusted-assets 子路由。
 * @updated 2027-01-01T03:11:25+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  externalPluginCheckUpdateRequestSchema,
  externalPluginInstallRequestSchema,
  externalPluginPreviewRequestSchema,
  externalPluginScanLocalRequestSchema,
  pluginSettingsPatchSchema,
  pluginStoragePutRequestSchema,
  pluginWsTicketRequestSchema,
} from '#shared/plugins/index.js';
import type {
  ExternalPluginInstallerService,
  ExternalPluginWorkerHost,
  PluginLifecycleService,
  PluginStorageService,
} from '#server/modules/plugins/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';
import { createExternalPluginAssetRoute } from './asset-route.js';
import { createOrcaMarketRoutes } from './orca-market.js';
import { createPluginRuntimeShimRoute } from './runtime-shims.js';
import { createTrustedPluginAssetRoute } from './trusted-asset-route.js';

export function createPluginRoutes(options: {
  dataDir?: string;
  lifecycle: PluginLifecycleService;
  storage: PluginStorageService;
  installer: ExternalPluginInstallerService;
  workerHost?: ExternalPluginWorkerHost;
  isShuttingDown(): boolean;
}): RouteHandler {
  const { lifecycle, storage, installer, workerHost, isShuttingDown } = options;
  const assetRoute = createExternalPluginAssetRoute(lifecycle);
  const orcaMarketRoute = createOrcaMarketRoutes(options.dataDir);
  const runtimeShimRoute = createPluginRuntimeShimRoute();
  const trustedAssetRoute = createTrustedPluginAssetRoute(lifecycle);
  const workerCallSchema = z.strictObject({
    method: z.string().trim().min(1).max(128),
    params: z.unknown().optional(),
    projectId: z.string().nullable().optional(),
  });

  function assertNotShuttingDown(): void {
    if (isShuttingDown()) {
      throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不接受插件变更请求。', 503);
    }
  }

  return async (request) => {
    if (await assetRoute(request)) return true;
    if (await orcaMarketRoute(request)) return true;
    if (await runtimeShimRoute(request)) return true;
    if (await trustedAssetRoute(request)) return true;

    const { req, res, url, parts, method } = request;

    // GET/PATCH /api/settings/plugins
    if (
      parts.length === 3 &&
      parts[0] === 'api' &&
      parts[1] === 'settings' &&
      parts[2] === 'plugins'
    ) {
      if (method === 'GET') {
        return json(res, {
          preferences: lifecycle.readPreferences(),
          installed: lifecycle.listInstalled(),
        });
      }
      if (method === 'PATCH') {
        assertNotShuttingDown();
        const patch = pluginSettingsPatchSchema.parse(await body(req));
        if ('allowTrustedHostPlugins' in patch) {
          return json(res, await lifecycle.updateTrustPolicy(patch));
        }
        const updated = await lifecycle.updatePreference(patch);
        return json(res, updated);
      }
    }

    // Read-only runtime diagnostics: GET /api/plugins/diagnostics
    if (
      parts.length === 3 &&
      parts[0] === 'api' &&
      parts[1] === 'plugins' &&
      parts[2] === 'diagnostics' &&
      method === 'GET'
    ) {
      return json(res, {
        generatedAt: Date.now(),
        workers: workerHost ? workerHost.getDiagnostics() : [],
      });
    }

    // External plugin install/preview/update/uninstall
    if (parts[0] === 'api' && parts[1] === 'plugins' && parts[2] === 'external') {
      if (parts.length === 4 && parts[3] === 'preview' && method === 'POST') {
        const input = externalPluginPreviewRequestSchema.parse(await body(req));
        return json(res, await installer.preview(input.source));
      }
      if (parts.length === 4 && parts[3] === 'scan-local' && method === 'POST') {
        const input = externalPluginScanLocalRequestSchema.parse(await body(req));
        return json(res, await installer.scanLocal(input.path));
      }
      if (parts.length === 4 && parts[3] === 'install' && method === 'POST') {
        assertNotShuttingDown();
        const input = externalPluginInstallRequestSchema.parse(await body(req));
        return json(res, await installer.install(input));
      }
      if (parts.length === 4 && parts[3] === 'check-update' && method === 'POST') {
        const input = externalPluginCheckUpdateRequestSchema.parse(await body(req));
        return json(res, await installer.checkUpdate(input.pluginId));
      }
      if (parts.length === 4 && parts[3] === 'update-all-local' && method === 'POST') {
        assertNotShuttingDown();
        return json(res, await installer.updateAllLocal());
      }
      if (parts.length === 4 && method === 'DELETE') {
        assertNotShuttingDown();
        const pluginId = parts[3] ?? '';
        const clearData = url.searchParams.get('clearData') === 'true';
        return json(res, await installer.uninstall(pluginId, { clearData }));
      }
    }

    // Generic PluginStorage:
    // GET /api/plugins/:pluginId/storage?scope=global&prefix=...&key=...
    // PUT /api/plugins/:pluginId/storage/:key   body: { scope, value }
    // DELETE /api/plugins/:pluginId/storage/:key?scope=global
    if (parts[0] === 'api' && parts[1] === 'plugins' && parts[3] === 'storage') {
      const pluginId = parts[2] ?? '';
      const scope = url.searchParams.get('scope') ?? 'global';
      if (parts.length === 4 && method === 'GET') {
        const key = url.searchParams.get('key');
        if (key) {
          const item = storage.get(pluginId, scope, key);
          return json(res, { item: item ?? null });
        }
        const prefix = url.searchParams.get('prefix') ?? undefined;
        return json(res, { items: storage.list(pluginId, scope, prefix) });
      }
      if (parts.length === 5) {
        const key = parts[4] ?? '';
        if (method === 'PUT') {
          assertNotShuttingDown();
          const parsed = pluginStoragePutRequestSchema.parse(await body(req));
          const item = storage.put(pluginId, parsed.scope, key, parsed.value);
          return json(res, { item });
        }
        if (method === 'DELETE') {
          assertNotShuttingDown();
          return json(res, storage.remove(pluginId, scope, key));
        }
      }
    }

    // External plugin backend worker RPC: POST /api/plugins/:pluginId/worker/call
    if (
      parts.length === 5 &&
      parts[0] === 'api' &&
      parts[1] === 'plugins' &&
      parts[3] === 'worker' &&
      parts[4] === 'call' &&
      method === 'POST'
    ) {
      assertNotShuttingDown();
      if (!workerHost) {
        throw new AppError(
          'PLUGIN_WORKER_UNAVAILABLE',
          '当前运行时未启用外部插件 Worker 宿主。',
          503,
        );
      }
      const pluginId = parts[2] ?? '';
      const parsed = workerCallSchema.parse(await body(req));
      const result = await workerHost.call(pluginId, parsed.method, parsed.params, {
        projectId: parsed.projectId ?? undefined,
      });
      return json(res, { result });
    }

    // Tier 2 plugin WebSocket single-use ticket: POST /api/plugins/:pluginId/ws-ticket
    if (
      parts.length === 4 &&
      parts[0] === 'api' &&
      parts[1] === 'plugins' &&
      parts[3] === 'ws-ticket' &&
      method === 'POST'
    ) {
      assertNotShuttingDown();
      if (!workerHost) {
        throw new AppError(
          'PLUGIN_WORKER_UNAVAILABLE',
          '当前运行时未启用外部插件 Worker 宿主。',
          503,
        );
      }
      const pluginId = parts[2] ?? '';
      const rawBody = await body(req);
      const parsed = pluginWsTicketRequestSchema.parse(rawBody ?? {});
      const origin =
        typeof req.headers.origin === 'string' && req.headers.origin
          ? req.headers.origin
          : `http://${req.headers.host ?? '127.0.0.1'}`;
      const issued = workerHost.issueWsTicket(pluginId, {
        projectId: parsed.projectId ?? null,
        origin,
      });
      return json(res, issued);
    }

    return false;
  };
}
