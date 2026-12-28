/**
 * @file 提供 Skill Markdown 静态巡检、作用域判定与共享 MCP 识别函数。
 * @implementation 解析 YAML frontmatter 与引用路径，校验描述长度与包内引用，并隔离全局/当前项目 Skill 判定及斜杠命令解析。
 * @updated 2026-12-28T13:02:00-08:00
 */
import { posix } from 'node:path';
import { parseDocument } from 'yaml';
import { AppError } from '#shared/errors.js';
import {
  EXTENSION_DESCRIPTION_MAX,
  extensionDiagnosticMessages,
  extensionSelectionsSchema,
  type Extension,
  type SkillPackage,
  type UsedExtension,
} from '#shared/extensions/extensions.js';
import type { Store } from '#server/store.js';

export type McpExtension = Extract<Extension, { kind: 'mcp' }>;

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
      const firstError = document.errors[0];
      if (firstError) throw firstError;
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

export function browserProvider(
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

export const globalSkillScope = 'atelier:global-skills';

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
