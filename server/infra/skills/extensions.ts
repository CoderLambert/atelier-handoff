/**
 * @file 管理应用级 Skill、项目扩展及运行时扩展选择。
 * @implementation 隔离应用库与项目目录；按来源版本显式复制旧项目 Skill，校验重名和副本冲突，并解析斜杠选择及工具授权。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { Mode } from '#shared/agents.js';
import {
  EXTENSION_DESCRIPTION_MAX,
  extensionDiagnosticMessages,
  extensionInputSchema,
  extensionSelectionsSchema,
  extensionVersionSchema,
  type Extension,
  type ExtensionSelection,
  type SkillPackage,
  type UsedExtension,
} from '#shared/extensions/extensions.js';
import { Store } from '#server/store.js';
import type { PublicEntry } from './types.js';
import type { PublicImportInput } from '#shared/extensions/public-extensions.js';
import { fingerprint } from '../attachments/files.js';

type McpExtension = Extract<Extension, { kind: 'mcp' }>;

export function isSharedMcp(item: Extension): item is McpExtension {
  return (
    item.kind === 'mcp' &&
    item.transport.type === 'stdio' &&
    item.provider !== 'playwright-browser' &&
    item.shareAcrossProjects === true &&
    item.enabled &&
    item.status === 'connected' &&
    item.allowedTools.some(({ name }) => item.tools.some((tool) => tool.name === name))
  );
}
export const extensionSelections = extensionSelectionsSchema;
const extensionInput = extensionInputSchema;

function packagedReference(reference: string, files: ReadonlySet<string>): boolean {
  try {
    const decoded = decodeURIComponent(reference.split(/[?#]/, 1)[0] ?? '');
    const relative = decoded.replace(/^\$\{CLAUDE_SKILL_DIR\}(?:\/|$)/, '');
    if (!relative) return true;
    if (/[\\:\u0000-\u001f\u007f]/.test(relative) || posix.isAbsolute(relative)) return false;
    const path = posix.normalize(relative).replace(/\/$/, '');
    return (
      path !== '..' &&
      !path.startsWith('../') &&
      (files.has(path) || [...files].some((file) => file.startsWith(path + '/')))
    );
  } catch {
    return false;
  }
}

export function inspectMarkdown(
  body: string,
  skillPackage?: SkillPackage,
  localReferences = false,
) {
  const normalized = body.replace(/^﻿/, '').replaceAll('\r\n', '\n');
  const frontmatter = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  let metadata: Record<string, unknown> = {};
  let compatibility: string | undefined;
  const frontmatterYaml = frontmatter?.[1];
  if (frontmatterYaml !== undefined) {
    try {
      const document = parseDocument(frontmatterYaml, { uniqueKeys: true });
      if (document.errors.length) throw document.errors[0];
      const parsed: unknown = document.toJS({ maxAliasCount: 0 });
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      metadata = parsed as Record<string, unknown>;
    } catch {
      compatibility = extensionDiagnosticMessages.invalidFrontmatter;
    }
  } else if (normalized.startsWith('---\n'))
    compatibility = extensionDiagnosticMessages.unclosedFrontmatter;
  const text = (frontmatter ? normalized.slice(frontmatter[0].length) : normalized).trim();
  if (!text) compatibility ??= extensionDiagnosticMessages.emptyBody;
  let unsupportedReference = false;
  if (skillPackage) {
    const files = new Set(skillPackage.files.map((file) => file.path));
    for (const link of text.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))/g)) {
      const reference = link[1] ?? link[2];
      if (!reference) continue;
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(reference) && !/^file:/i.test(reference)) continue;
      if (!packagedReference(reference, files)) unsupportedReference = true;
    }
    for (const reference of text.matchAll(/\$\{CLAUDE_SKILL_DIR\}(?:\/[^\s"'`<>(){}]*)?/g)) {
      if (!packagedReference(reference[0], files)) unsupportedReference = true;
    }
  } else if (!localReferences) {
    unsupportedReference =
      /\$\{CLAUDE_SKILL_DIR\}|\]\((?:\.\/|\.\.\/|(?:scripts|references|assets)\/)/m.test(text);
  }
  if (
    ['hooks', 'mcpServers', 'context', 'agent'].some((key) => Object.hasOwn(metadata, key)) ||
    (skillPackage &&
      ['permissions', 'permissionMode', 'dangerouslySkipPermissions', 'trust', 'trusted'].some(
        (key) => Object.hasOwn(metadata, key),
      )) ||
    (skillPackage ? /!`/ : /(?:^|\s)!`/m).test(text) ||
    unsupportedReference ||
    metadata['allowed-tools'] !== undefined
  ) {
    compatibility ??= skillPackage
      ? extensionDiagnosticMessages.unsupportedPackage
      : extensionDiagnosticMessages.unsupportedMarkdown;
  }
  return {
    text,
    supported: !compatibility,
    compatibility,
    userInvocable: metadata['user-invocable'] !== false,
    modelInvocable: metadata['disable-model-invocation'] !== true,
    name: typeof metadata.name === 'string' ? metadata.name : undefined,
    description:
      typeof metadata.description === 'string'
        ? metadata.description.slice(0, EXTENSION_DESCRIPTION_MAX)
        : '',
    whenToUse:
      typeof metadata.when_to_use === 'string' && metadata.when_to_use.trim()
        ? metadata.when_to_use.trim().slice(0, EXTENSION_DESCRIPTION_MAX)
        : undefined,
    argumentHint:
      typeof metadata['argument-hint'] === 'string' && metadata['argument-hint'].trim()
        ? metadata['argument-hint'].trim().slice(0, 120)
        : undefined,
    paths:
      typeof metadata.paths === 'string' && metadata.paths.trim()
        ? metadata.paths.trim()
        : Array.isArray(metadata.paths) &&
            metadata.paths.every((entry): entry is string => typeof entry === 'string')
          ? (() => {
              const cleaned = metadata.paths.map((entry) => entry.trim()).filter(Boolean);
              return cleaned.length ? cleaned : undefined;
            })()
          : undefined,
  };
}

function browserProvider(
  transport: McpExtension['transport'],
): Pick<McpExtension, 'provider' | 'browserOrigins'> {
  if (
    transport.type !== 'stdio' ||
    !transport.args.some((arg) => arg.replaceAll('\\', '/').endsWith('/@playwright/mcp/cli.js'))
  )
    return { provider: 'mcp' };
  const prefix = '--allowed-origins=';
  const flag = transport.args.find((arg) => arg.startsWith(prefix));
  const index = transport.args.indexOf('--allowed-origins');
  const allowed =
    flag?.slice(prefix.length) ?? (index >= 0 ? transport.args[index + 1] : undefined);
  return { provider: 'playwright-browser', browserOrigins: allowed?.split(';').filter(Boolean) };
}

const globalSkillScope = 'atelier:global-skills';

export function extensionSlash(text: string) {
  const match = /^\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,63})(?:\s+|$)/u.exec(text);
  const name = match?.[1];
  return match && name ? { name, args: text.slice(match[0].length).trim() } : undefined;
}

export function isGlobalSkill(item: Extension) {
  return item.kind === 'skill' && item.projectId === globalSkillScope;
}

export function isCurrentProjectSkill(
  store: Pick<Store, 'get'>,
  projectId: string,
  { source, id, version }: UsedExtension,
) {
  if (source && source !== 'atelier') return false;
  try {
    const current = store.get('extensions', id);
    return (
      current.kind === 'skill' &&
      !isGlobalSkill(current) &&
      current.enabled &&
      current.version === version &&
      current.projectId === projectId
    );
  } catch (error) {
    if (error instanceof AppError && error.code === 'NOT_FOUND') return false;
    throw error;
  }
}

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

  savePublic(projectId: string, entry: PublicEntry, update?: { id: string; version: number }) {
    this.requireProject(projectId);
    return this.savePublicScoped(projectId, entry, update);
  }

  saveGlobalPublic(entry: PublicEntry, update?: { id: string; version: number }) {
    return this.savePublicScoped(globalSkillScope, entry, update);
  }

  private savePublicScoped(
    projectId: string,
    entry: PublicEntry,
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
    const supplied = new Map(selections.map((selection) => [selection.id, selection]));
    const catalog = [
      ...(scope || !selections.length ? this.list(projectId) : this.selectionCatalog(projectId)),
      ...(!scope
        ? (context?.globalSkills ?? []).filter(
            (item) => isGlobalSkill(item) && supplied.has(item.id),
          )
        : []),
    ].filter((item) => !scope || scope.has(item.id));
    const byId = new Map(catalog.map((item) => [item.id, item]));
    const exact = ({ id, version }: ExtensionSelection) => {
      const item = byId.get(id);
      if (!item || !item.enabled || item.version !== version)
        throw new AppError(
          'EXTENSION_CHANGED',
          '所选扩展已禁用、移动或更新，请移除旧选择后重新选取。',
          409,
        );
      return item;
    };
    const slash = extensionSlash(text);
    const args = slash?.args ?? text;
    const slashSelectionId = context?.slashSelectionId;
    const hostSlashIds = context?.hostSlashIds ?? [];
    const hostSlash = slashSelectionId
      ? hostSlashIds.includes(slashSelectionId)
      : hostSlashIds.length > 0;
    if (slashSelectionId) {
      const selection = supplied.get(slashSelectionId);
      const target = selection && exact(selection);
      if (
        !slash ||
        (!hostSlash && (!target || target.kind === 'mcp' || target.name !== slash.name))
      )
        throw new AppError('EXTENSION_SLASH_MISMATCH', '斜杠命令与所选扩展不匹配，请重新选择。');
    } else if (slash) {
      for (const selection of supplied.values()) exact(selection);
      const pinned = catalog.filter(
        (entry) => entry.kind !== 'mcp' && entry.name === slash.name && supplied.has(entry.id),
      );
      const matchCount = pinned.length + hostSlashIds.length;
      if (matchCount > 1)
        throw new AppError('EXTENSION_UNAVAILABLE', `/${slash.name} 存在多个已选项。`, 409);
      if (matchCount === 0) {
        const item = catalog.find(
          (entry) => entry.kind !== 'mcp' && entry.name === slash.name && !isGlobalSkill(entry),
        );
        if (!item)
          throw new AppError(
            'EXTENSION_UNKNOWN',
            `找不到 /${slash.name}，可在扩展页导入或从输入框选择。`,
          );
        supplied.set(item.id, { id: item.id, version: item.version });
      }
    }
    if (!scope) {
      for (const item of catalog) {
        if (
          item.kind !== 'mcp' ||
          this.isLegacyBrowserUnavailable(item) ||
          !item.enabled ||
          item.shareAcrossProjects ||
          !item.autoUseInChat ||
          item.status !== 'connected' ||
          supplied.has(item.id)
        )
          continue;
        const tools = item.allowedTools
          .filter(
            (tool) =>
              (mode === 'edit' || tool.access === 'read') &&
              item.tools.some(({ name }) => name === tool.name),
          )
          .map(({ name }) => name);
        if (tools.length) supplied.set(item.id, { id: item.id, version: item.version, tools });
      }
    }
    const instructions: string[] = [];
    const used: UsedExtension[] = [];
    const mcp: McpExtension[] = [];
    for (const selection of supplied.values()) {
      const item = exact(selection);
      const reference = { id: item.id, kind: item.kind, name: item.name, version: item.version };
      if (item.kind !== 'mcp') {
        if (item.kind === 'skill' && selection.tools !== undefined)
          throw new AppError('EXTENSION_UNAVAILABLE', 'Skill 选择不包含 MCP 工具。', 409);
        if (!item.supported || !item.userInvocable)
          throw new AppError('EXTENSION_UNAVAILABLE', `/${item.name} 当前无法手动调用。`, 409);
        const template = inspectMarkdown(item.body, item.package).text;
        const rendered = template.replaceAll('$ARGUMENTS', () =>
          slash && (slashSelectionId ? item.id !== slashSelectionId : item.name !== slash.name)
            ? text
            : args,
        );
        instructions.push(`扩展 ${item.name}（${item.kind}）说明：\n${rendered}`);
        used.push(reference);
        continue;
      }
      if (this.isLegacyBrowserUnavailable(item))
        throw new AppError(
          'LEGACY_BROWSER_UNAVAILABLE',
          '请移除本轮的 Playwright 选择，然后在右侧浏览器面板启用 Agent 控制。',
          409,
        );
      const shared = item.projectId !== projectId;
      const allowed = item.allowedTools.filter(
        (tool) =>
          (selection.tools === undefined || selection.tools.includes(tool.name)) &&
          (mode === 'edit' || (!shared && tool.access === 'read')) &&
          (!shared || item.tools.some(({ name }) => name === tool.name)),
      );
      if (
        !allowed.length ||
        selection.tools?.some((name) => !allowed.some((tool) => tool.name === name))
      ) {
        throw new AppError(
          'MCP_TOOL_NOT_ALLOWED',
          '所选 MCP 工具未授权或需要切换到受控修改。',
          403,
        );
      }
      mcp.push({ ...item, allowedTools: allowed });
      used.push({ ...reference, tools: allowed.map((tool) => tool.name) });
    }
    return {
      prompt: instructions.length
        ? `${instructions.join('\n\n')}\n\n本轮用户要求：\n${args}`
        : hostSlash
          ? args
          : text,
      used,
      mcp,
    };
  }
}

export interface ExtensionBundle {
  prompt: string;
  used: UsedExtension[];
  mcp: McpExtension[];
}
export type EnabledMcp = McpExtension;
