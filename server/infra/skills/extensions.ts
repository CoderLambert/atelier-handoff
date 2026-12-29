/**
 * @file 管理应用级 Skill、项目扩展及运行时扩展选择。
 * @implementation 隔离应用库与项目目录；按来源版本显式复制旧项目 Skill，校验重名和副本冲突，并委托 extension-inspect 执行 Markdown 静态巡检与作用域判定。
 * @updated 2026-12-26T20:08:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { Mode } from '#shared/agents.js';
import {
  extensionInputSchema,
  extensionVersionSchema,
  type Extension,
  type ExtensionSelection,
  type SkillPackage,
} from '#shared/extensions/extensions.js';
import { Store } from '#server/store.js';
import type { SkillPublicEntry } from './types.js';
import type { PublicImportInput } from '#shared/extensions/public-extensions.js';
import { fingerprint } from '../attachments/files.js';
import {
  browserProvider,
  extensionSelections,
  extensionSlash,
  globalSkillScope,
  inspectMarkdown,
  isCurrentProjectSkill,
  isGlobalSkill,
  isSharedMcp,
  type McpExtension,
} from './extension-inspect.js';
import { resolveProjectExtensionBundle, type ExtensionBundle } from './extension-resolver.js';

const extensionInput = extensionInputSchema;

export {
  extensionSelections,
  extensionSlash,
  inspectMarkdown,
  isCurrentProjectSkill,
  isGlobalSkill,
  isSharedMcp,
};

export class ProjectExtensions {
  constructor(
    private store: Store,
    private readonly desktop = false,
  ) {}

  isLegacyBrowserUnavailable(item: Extension): boolean {
    return this.desktop && item.kind === 'mcp' && item.provider === 'playwright-browser';
  }

  assignLegacyProviders(): void {
    this.store.transaction(() => {
      for (const item of this.store.list('extensions')) {
        if (item.kind === 'mcp' && !item.provider)
          this.store.put('extensions', { ...item, ...browserProvider(item.transport) });
      }
    });
  }

  private requireProject(projectId: string) {
    if (projectId === globalSkillScope) throw new AppError('NOT_FOUND', '项目不存在。', 404);
    this.store.get('projects', projectId);
  }

  private scopedCatalog(projectId: string): Extension[] {
    if (projectId !== globalSkillScope) this.requireProject(projectId);
    return this.store
      .list('extensions')
      .filter((item) =>
        projectId === globalSkillScope ? isGlobalSkill(item) : item.projectId === projectId,
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  list(projectId: string): Extension[] {
    if (projectId === globalSkillScope) throw new AppError('NOT_FOUND', '项目不存在。', 404);
    return this.scopedCatalog(projectId);
  }

  listGlobalSkills(): Extension[] {
    return this.scopedCatalog(globalSkillScope);
  }

  installedSkills(projectId: string): Extension[] {
    return [
      ...this.list(projectId).filter((item) => item.kind === 'skill'),
      ...this.listGlobalSkills(),
    ];
  }

  selectionCatalog(projectId: string): Extension[] {
    const local = this.list(projectId);
    const names = new Set(local.filter((item) => item.kind === 'mcp').map(({ name }) => name));
    const shared = this.store
      .list('extensions')
      .filter(
        (item) =>
          item.projectId !== projectId &&
          item.projectId !== globalSkillScope &&
          isSharedMcp(item) &&
          !names.has(item.name),
      );
    return [...local, ...shared].sort((a, b) => a.name.localeCompare(b.name));
  }

  private getScoped(projectId: string, id: string): Extension {
    try {
      const record = this.store.get('extensions', id);
      if (projectId === globalSkillScope ? isGlobalSkill(record) : record.projectId === projectId)
        return record;
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
    }
    throw new AppError('NOT_FOUND', '扩展不存在。', 404);
  }

  get(projectId: string, id: string): Extension {
    this.requireProject(projectId);
    return this.getScoped(projectId, id);
  }

  save(projectId: string, raw: unknown, id?: string): Extension {
    this.requireProject(projectId);
    return this.store.transaction(() => this.saveRecord(projectId, raw, id));
  }

  saveGlobalSkill(raw: unknown, id?: string): Extension {
    return this.store.transaction(() => this.saveRecord(globalSkillScope, raw, id));
  }

  copyLegacySkill(projectId: string, id: string, version: number) {
    return this.store.transaction(() => {
      const source = this.get(projectId, id);
      if (source.kind !== 'skill') throw new AppError('INVALID_INPUT', '请选择旧项目 Skill。');
      if (source.version !== version)
        throw new AppError('EXTENSION_CHANGED', '配置已更新，请重新选择。', 409);
      const global = this.listGlobalSkills();
      const copy = global.find(
        (item) => item.copiedFrom?.id === id && item.copiedFrom.version === version,
      );
      if (copy) {
        if (copy.version !== 1)
          throw new AppError('EXTENSION_CHANGED', '全局副本已修改，不能重新复制并覆盖。', 409);
        return { item: copy, changed: false };
      }
      if (global.some((item) => item.name === source.name))
        throw new AppError('EXTENSION_NAME_TAKEN', '全局库已有同名 Skill。', 409);
      return {
        item: this.store.put('extensions', {
          ...source,
          id: randomUUID(),
          projectId: globalSkillScope,
          version: 1,
          autoInvoke: false,
          copiedFrom: { id, version },
        }),
        changed: true,
      };
    });
  }

  private saveRecord(
    projectId: string,
    raw: unknown,
    id?: string,
    importedPackage?: SkillPackage,
  ): Extension {
    const catalog = this.scopedCatalog(projectId);
    const previous = id ? this.getScoped(projectId, id) : undefined;
    if (previous) {
      const update = z.object({ version: extensionVersionSchema }).passthrough().parse(raw);
      if (update.version !== previous.version)
        throw new AppError('EXTENSION_CHANGED', '配置已更新，请刷新后重新编辑。', 409);
    }
    const supplied = z.record(z.string(), z.unknown()).parse(raw);
    const input = extensionInput.parse({ ...previous, ...supplied });
    if (
      projectId === globalSkillScope ? input.kind !== 'skill' : !previous && input.kind === 'skill'
    )
      throw new AppError('EXTENSION_KIND', '新 Skill 只能安装到全局库。', 409);
    if (previous && previous.kind !== input.kind)
      throw new AppError('EXTENSION_KIND', '扩展类型无法修改。');
    if (
      catalog.some(
        (item) =>
          item.id !== id &&
          item.name === input.name &&
          (item.kind === 'mcp') === (input.kind === 'mcp'),
      )
    ) {
      throw new AppError('EXTENSION_NAME_TAKEN', '当前项目已有同名扩展。', 409);
    }
    const base = {
      id: id ?? randomUUID(),
      projectId,
      version: (previous?.version ?? 0) + 1,
      name: input.name,
      description: input.description,
      enabled: input.enabled,
      origin: previous?.origin,
      ...(previous?.copiedFrom ? { copiedFrom: previous.copiedFrom } : {}),
    };
    let record: Extension;
    if (input.kind === 'mcp') {
      const sameTransport =
        previous?.kind === 'mcp' &&
        JSON.stringify({ ...previous.transport, keepAlive: undefined }) ===
          JSON.stringify({ ...input.transport, keepAlive: undefined });
      const tools = sameTransport ? previous.tools : [];
      const allowedTools = [
        ...new Map(input.allowedTools.map((entry) => [entry.name, entry])).values(),
      ].filter((entry) => tools.some((tool) => tool.name === entry.name));
      const provider = browserProvider(input.transport);
      const shareAcrossProjects =
        input.transport.type === 'stdio' &&
        provider.provider !== 'playwright-browser' &&
        input.shareAcrossProjects === true;
      record = {
        ...base,
        kind: 'mcp',
        transport: input.transport,
        ...provider,
        ...(input.shareAcrossProjects !== undefined ? { shareAcrossProjects } : {}),
        autoUseInChat: shareAcrossProjects ? false : input.autoUseInChat,
        source:
          input.transport.type === 'stdio'
            ? '本机进程'
            : input.transport.type === 'sse'
              ? 'SSE'
              : 'HTTP',
        tools,
        allowedTools,
        status: sameTransport ? previous.status : undefined,
        statusMessage: sameTransport ? previous.statusMessage : undefined,
      };
    } else {
      const savedPackage =
        input.kind === 'skill'
          ? (importedPackage ?? (previous?.kind === 'skill' ? previous.package : undefined))
          : undefined;
      const skillPackage =
        savedPackage &&
        !importedPackage &&
        previous?.kind === 'skill' &&
        previous.body !== input.body
          ? {
              ...savedPackage,
              files: savedPackage.files.map((file) =>
                file.path === 'SKILL.md'
                  ? { ...file, data: Buffer.from(input.body).toString('base64') }
                  : file,
              ),
            }
          : savedPackage;
      const meta = inspectMarkdown(input.body, skillPackage);
      record = {
        ...base,
        kind: input.kind,
        body: input.body,
        ...(skillPackage ? { package: skillPackage } : {}),
        source: input.source,
        supported: meta.supported,
        compatibility: meta.compatibility,
        userInvocable: meta.userInvocable,
        ...(input.kind === 'skill'
          ? {
              autoInvoke: projectId === globalSkillScope ? false : input.autoInvoke,
              modelInvocable: meta.modelInvocable,
            }
          : {}),
        enabled: meta.supported && base.enabled,
        description: base.description || meta.description,
      };
    }
    return this.store.put('extensions', record);
  }

  private assertPublicUnedited(item: Extension, checkLegacyMetadata = false) {
    if (item.kind === 'mcp' || !item.origin) return;
    const origin = item.origin;
    if (
      (/^[a-f0-9]{64}$/.test(origin.revision) && fingerprint(item.body) !== origin.revision) ||
      (origin.importedName !== undefined && item.name !== origin.importedName) ||
      (origin.importedDescription !== undefined &&
        item.description !== origin.importedDescription) ||
      (checkLegacyMetadata &&
        !origin.github &&
        item.description !== inspectMarkdown(item.body).description.trim())
    )
      throw new AppError(
        'PUBLIC_LOCAL_MODIFIED',
        '此扩展包含本地修改，请保留副本后恢复来源内容，或移除原条目后再导入。',
        409,
      );
  }

  installedGlobalGithubVersion(input: PublicImportInput) {
    if (input.update || !input.github || !input.packageDigest || input.kind !== 'skill') return;
    const pin = input.github;
    const existing = this.listGlobalSkills().find(
      (item) =>
        item.kind === 'skill' &&
        item.origin?.location === input.source &&
        item.origin.key === input.key &&
        item.origin.revision === input.revision &&
        item.origin.github?.commit === pin.commit &&
        item.origin.github.ref === pin.ref &&
        item.origin.github.path === pin.path &&
        item.package?.digest === input.packageDigest,
    );
    if (existing) this.assertPublicUnedited(existing);
    return existing;
  }

  savePublic(projectId: string, entry: SkillPublicEntry, update?: { id: string; version: number }) {
    this.requireProject(projectId);
    return this.savePublicScoped(projectId, entry, update);
  }

  saveGlobalPublic(entry: SkillPublicEntry, update?: { id: string; version: number }) {
    return this.savePublicScoped(globalSkillScope, entry, update);
  }

  private savePublicScoped(
    projectId: string,
    entry: SkillPublicEntry,
    update?: { id: string; version: number },
  ) {
    if (projectId === globalSkillScope ? entry.kind !== 'skill' : !update && entry.kind === 'skill')
      throw new AppError('EXTENSION_KIND', '新 Skill 只能安装到全局库。', 409);
    if (!entry.revision || entry.issue)
      throw new AppError(
        'PUBLIC_SOURCE_UNSUPPORTED',
        entry.issue || '请先选择并预览要导入的条目。',
      );
    const revision = entry.revision;
    return this.store.transaction(() => {
      const previous = update ? this.getScoped(projectId, update.id) : undefined;
      if (
        update &&
        (!previous?.origin ||
          previous.origin.location !== entry.location ||
          previous.origin.key !== entry.key ||
          previous.version !== update.version ||
          previous.kind !== entry.kind)
      ) {
        throw new AppError('EXTENSION_CHANGED', '扩展来源或版本已变化，请刷新后重新同步。', 409);
      }
      const sameContent = (item: Extension) =>
        item.origin?.revision === entry.revision &&
        item.origin?.upstreamVersion === entry.upstreamVersion &&
        (item.kind === 'mcp' || item.package?.digest === entry.package?.digest);
      if (previous) {
        if (entry.github) this.assertPublicUnedited(previous, true);
        if (sameContent(previous)) return { item: previous, changed: false };
        if (!entry.github) this.assertPublicUnedited(previous);
      }
      if (!previous) {
        const existing = this.scopedCatalog(projectId).find(
          (item) =>
            item.kind === entry.kind &&
            item.origin?.location === entry.location &&
            item.origin.key === entry.key,
        );
        const identicalGithubVersion =
          entry.github &&
          this.scopedCatalog(projectId).find(
            (item) =>
              item.kind === 'skill' &&
              item.origin?.key === entry.key &&
              item.origin.github?.commit === entry.github?.commit &&
              item.origin.location.split('/').slice(0, 5).join('/').toLowerCase() ===
                entry.location.split('/').slice(0, 5).join('/').toLowerCase() &&
              sameContent(item),
          );
        if (identicalGithubVersion) {
          this.assertPublicUnedited(identicalGithubVersion);
          return { item: identicalGithubVersion, changed: false };
        }
        if (existing) {
          if (entry.github && sameContent(existing)) {
            this.assertPublicUnedited(existing);
            return { item: existing, changed: false };
          }
          throw new AppError(
            'PUBLIC_SOURCE_EXISTS',
            '当前项目已导入此条目，请从对应卡片同步。',
            409,
          );
        }
      }
      const fields = {
        name: previous?.name ?? entry.name,
        description: entry.description,
        ...(previous ? { version: previous.version } : {}),
      };
      const payload =
        entry.kind === 'mcp'
          ? {
              ...fields,
              kind: entry.kind,
              transport: entry.transport,
              enabled:
                previous?.kind === 'mcp' &&
                previous.enabled &&
                JSON.stringify(previous.transport) === JSON.stringify(entry.transport),
            }
          : {
              ...fields,
              kind: entry.kind,
              body: entry.body,
              enabled: previous?.enabled ?? true,
              ...(!previous && (entry.github || entry.location.startsWith('skillhub:'))
                ? { autoInvoke: false }
                : {}),
            };
      const item = this.saveRecord(projectId, payload, previous?.id, entry.package);
      return {
        item: this.store.put('extensions', {
          ...item,
          source: entry.location,
          origin: {
            location: entry.location,
            key: entry.key,
            revision,
            sha256: entry.sha256,
            upstreamVersion: entry.upstreamVersion,
            ...(entry.github
              ? {
                  github: entry.github,
                  packageDigest: entry.package?.digest,
                  importedName: item.name,
                  importedDescription: item.description,
                }
              : {}),
          },
        }),
        changed: true,
      };
    });
  }

  remove(projectId: string, id: string) {
    this.get(projectId, id);
    this.store.delete('extensions', id);
  }

  removeGlobalSkill(id: string, version: number) {
    this.store.transaction(() => {
      if (this.getScoped(globalSkillScope, id).version !== version)
        throw new AppError('EXTENSION_CHANGED', '配置已更新，请重新选择。', 409);
      this.store.delete('extensions', id);
    });
  }

  recordTest(
    extension: McpExtension,
    result: Pick<McpExtension, 'tools' | 'status' | 'statusMessage'>,
  ): Extension {
    const current = this.get(extension.projectId, extension.id);
    if (current.kind !== 'mcp' || current.version !== extension.version)
      throw new AppError('EXTENSION_CHANGED', '配置在测试期间已更新，请重新测试。', 409);
    const tools = result.status === 'connected' ? result.tools : current.tools;
    const changed = JSON.stringify(tools) !== JSON.stringify(current.tools);
    return this.store.put('extensions', {
      ...current,
      ...result,
      tools,
      version: changed ? current.version + 1 : current.version,
      allowedTools: current.allowedTools.filter((entry) =>
        tools.some((tool) => tool.name === entry.name),
      ),
    });
  }

  resolve(
    projectId: string,
    mode: Mode,
    text: string,
    selections: ExtensionSelection[],
    scope?: ReadonlySet<string>,
    context?: { globalSkills?: Extension[]; hostSlashIds?: string[]; slashSelectionId?: string },
  ): ExtensionBundle {
    return resolveProjectExtensionBundle({
      projectId,
      mode,
      text,
      selections,
      scope,
      context,
      listCatalog: (pid) => this.list(pid),
      selectionCatalog: (pid) => this.selectionCatalog(pid),
      isLegacyBrowserUnavailable: (item) => this.isLegacyBrowserUnavailable(item),
    });
  }
}

export type { ExtensionBundle };
export type EnabledMcp = McpExtension;
