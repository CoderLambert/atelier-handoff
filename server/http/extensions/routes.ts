/**
 * @file 提供应用级 Skill、项目扩展、浏览器预览及公开来源的 HTTP 接口。
 * @implementation 区分应用库与项目范围，处理旧项目 Skill 复制、公开安装及预览，并将客户端断连传入长操作。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { z } from 'zod';
import { extensionVersionSchema } from '#shared/extensions/extensions.js';
import { mcpParseTextInputSchema } from '#shared/extensions/mcp-adapters.js';
import { githubPublicAuthPatch } from '#shared/extensions/github-public-auth.js';
import { publicImportSchema, publicPreviewSchema } from '#shared/extensions/public-extensions.js';
import { AppError, type SkillToolBinding } from '#shared/types.js';
import {
  createExtensionService,
  publicExtension,
  publicPreviewEntries,
  type ExtensionServiceOptions,
} from '#server/modules/extensions/index.js';
import { searchSkillHub } from '#server/infra/skills/skillhub.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler, RouteRequest } from '../types.js';

export interface ExtensionRoutesOptions extends ExtensionServiceOptions {
  skillToolBindings: {
    read(projectId: string, skillId: string): SkillToolBinding[];
    save(projectId: string, skillId: string, input: unknown): SkillToolBinding[];
  };
}

const skillHubQuery = z.string().trim().max(120);

export function createExtensionRoutes(options: ExtensionRoutesOptions): RouteHandler {
  const { extensions, getProject, githubPublicAuth, skillToolBindings } = options;
  const service = createExtensionService(options);

  async function publicSource({ req, res }: RouteRequest, id: string, projectId: string | null) {
    const payload = await body(req);
    const importing = id === 'public-import' ? publicImportSchema.parse(payload) : undefined;
    const input = importing ?? publicPreviewSchema.parse(payload);
    if (
      (projectId === null && input.kind !== 'skill') ||
      (projectId !== null && importing?.kind === 'skill' && !importing.update)
    )
      throw new AppError('EXTENSION_KIND', '新 Skill 只能安装到全局库。', 409);
    if (importing && projectId === null) {
      const installed = service.installedGlobalPublicImport(importing);
      if (installed) return json(res, installed);
    }
    // Stop network discovery on disconnect; persist only after the pinned preview matches.
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once('close', cancel);
    let items: Awaited<ReturnType<typeof service.fetchPublicEntries>>;
    try {
      items = await service.fetchPublicEntries(input, controller.signal);
      if (controller.signal.aborted) return true;
    } finally {
      res.off('close', cancel);
    }
    if (!importing) return json(res, { items: publicPreviewEntries(items) });
    const saved = await service.installPublicImport(projectId, importing, items);
    return json(res, saved, saved.changed && !importing.update ? 201 : 200);
  }

  async function globalSkills(request: RouteRequest) {
    const { req, res, url, parts, method } = request;
    if (parts.length === 2 && method === 'GET')
      return json(res, { items: extensions.listGlobalSkills().map(publicExtension) });
    if (parts.length === 2 && method === 'POST')
      return json(res, { item: publicExtension(extensions.saveGlobalSkill(await body(req))) }, 201);
    if (parts.length === 3) {
      const id = parts[2];
      if (id === 'skillhub-search' && method === 'GET') {
        const query = skillHubQuery.parse(url.searchParams.get('q') ?? '');
        return json(res, { items: await searchSkillHub(query) });
      }
      if ((id === 'public-preview' || id === 'public-import') && method === 'POST')
        return publicSource(request, id, null);
      if (id === 'copy-from-project' && method === 'POST') {
        const input = z
          .strictObject({
            projectId: z.uuid(),
            id: z.uuid(),
            version: extensionVersionSchema,
          })
          .parse(await body(req));
        const { item, changed } = extensions.copyLegacySkill(
          input.projectId,
          input.id,
          input.version,
        );
        return json(res, { item: publicExtension(item) }, changed ? 201 : 200);
      }
      if (method === 'PATCH') {
        const item = extensions.saveGlobalSkill(await body(req), z.uuid().parse(id));
        return json(res, { item: publicExtension(item) });
      }
      if (method === 'DELETE') {
        const version = z.coerce
          .number()
          .pipe(extensionVersionSchema)
          .parse(url.searchParams.get('version'));
        extensions.removeGlobalSkill(z.uuid().parse(id), version);
        return json(res, { ok: true });
      }
    }
    throw new AppError('NOT_FOUND', 'Skill 接口不存在。', 404);
  }

  return async (request) => {
    const { req, res, url, parts, method } = request;
    if (parts[0] === 'api' && parts[1] === 'skills') return globalSkills(request);
    if (url.pathname === '/api/extensions/github-connection') {
      if (method === 'GET') return json(res, { login: githubPublicAuth.read() });
      if (method === 'PUT') {
        const { connect } = githubPublicAuthPatch.parse(await body(req));
        return json(res, { login: await service.setGithubConnection(connect) });
      }
    }

    const [api, projects, projectId, resource, id, action] = parts;
    if (api !== 'api' || projects !== 'projects' || projectId === undefined) return false;
    if (resource === 'browser-preview' && parts.length === 4 && method === 'POST')
      return json(res, {
        frame: await service.browserPreview(projectId, url.searchParams.get('frame') === '1'),
      });
    if (resource !== 'extensions') return false;

    if (parts.length === 4 && method === 'GET')
      return json(res, {
        items: service.listPublicExtensions(projectId, url.searchParams.get('scope') === 'picker'),
      });
    if (parts.length === 4 && method === 'POST')
      return json(res, { item: extensions.save(projectId, await body(req)) }, 201);

    if (id !== undefined) {
      if (
        parts.length === 6 &&
        action === 'tool-bindings' &&
        (method === 'GET' || method === 'PUT')
      ) {
        service.requireSkill(projectId, id);
        const bindings =
          method === 'GET'
            ? skillToolBindings.read(projectId, id)
            : skillToolBindings.save(projectId, id, await body(req));
        return json(res, { bindings });
      }
      if (parts.length === 5 && id === 'skillhub-search' && method === 'GET') {
        getProject(projectId);
        const query = skillHubQuery.parse(url.searchParams.get('q') ?? '');
        return json(res, { items: await searchSkillHub(query) });
      }
      if (parts.length === 5 && id === 'mcp-discover' && method === 'GET') {
        return json(res, { sources: await service.discoverExternalMcps(projectId) });
      }
      if (parts.length === 5 && id === 'mcp-parse' && method === 'POST') {
        getProject(projectId);
        const input = mcpParseTextInputSchema.parse(await body(req));
        return json(res, { items: service.parseExternalMcp(input.text, input.source) });
      }
      if (
        parts.length === 5 &&
        method === 'POST' &&
        (id === 'public-preview' || id === 'public-import')
      ) {
        getProject(projectId);
        return publicSource(request, id, projectId);
      }
      if (parts.length === 5 && method === 'PATCH')
        return json(res, { item: await service.updateExtension(projectId, id, await body(req)) });
      if (parts.length === 5 && method === 'DELETE') {
        await service.removeExtension(projectId, id);
        return json(res, { ok: true });
      }
      if (parts.length === 6 && action === 'test' && method === 'POST') {
        await body(req);
        const runTest = await service.prepareMcpTest(projectId, id);
        const controller = new AbortController();
        const cancel = () => controller.abort();
        res.once('close', cancel);
        try {
          const result = await runTest(controller.signal);
          return result ? json(res, result) : true;
        } finally {
          res.off('close', cancel);
        }
      }
    }
    throw new AppError('NOT_FOUND', '扩展接口不存在。', 404);
  };
}
