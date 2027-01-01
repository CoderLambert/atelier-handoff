/**
 * @file 合并项目、个人、Profile 与内置子代理的只读预览。
 * @implementation 合并来源并固定版本；个人目录中已拒绝的链接不会遮蔽项目新建及授权。
 * @updated 2027-01-02T14:00:00+08:00
 */
import { homedir } from 'node:os';
import { AppError } from '#shared/errors.js';
import { join } from 'node:path';
import { fingerprint } from '#server/infra/attachments/path-policy.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { canAutoDelegate, type AgentCard, type Mode } from '#shared/agents.js';
import {
  subagentCatalogResponseSchema,
  subagentSlugSchema,
  type SubagentCatalogItem,
  type SubagentIssue,
} from '#shared/subagents/schema.js';
import { eligibleFile } from './auto-grants.js';
import { scanSubagentFiles } from './file-loader.js';
import { isReservedAgentName, parseNativeAgent } from './native.js';
import { previewTools } from './tool-preview.js';

interface CatalogInput {
  projectId: string;
  projectRoot: string;
  grants?: readonly { id: string; version: string }[];
  workingDirectory?: string;
  userAgentsDir?: string;
  profiles: readonly AgentCard[];
  mode: Mode;
}
const builtins = [
  {
    name: 'atelier-explore',
    description: 'Read-only project exploration',
    tools: ['Read', 'Glob', 'Grep'],
  },
  {
    name: 'atelier-worker',
    description: 'Project implementation',
    tools: ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash'],
  },
  {
    name: 'snippet-architect',
    description: 'Snippet Studio',
    tools: [
      'snippet_list_packs',
      'snippet_get_pack',
      'snippet_validate',
      'snippet_upsert',
      'snippet_patch_items',
      'snippet_delete',
    ],
  },
];
function publicText(value: string) {
  return redactSecrets(value, 'diagnostic')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s]+/giu, '[URL]')
    .replace(/(^|[\s(=:["'`，：])(?:[a-z]:[\\/]|\/|\\\\)[^\s]*/giu, '$1[path]');
}
function alias(name: string, id: string) {
  const lower = name.toLowerCase();
  return subagentSlugSchema.safeParse(lower).success ? lower : `role-${id.slice(0, 16)}`;
}

function sourceId(projectId: string, source: SubagentCatalogItem['source'], key: string) {
  return fingerprint(JSON.stringify([projectId, source, key]));
}

export function profileReference(card: AgentCard) {
  const id = sourceId(card.projectId, 'project_profile', card.id);
  const name = publicText(card.config.name);
  return { id, name, slug: alias(name, id), version: card.revisionId };
}

function groupBy(items: SubagentCatalogItem[], key: (item: SubagentCatalogItem) => string) {
  const groups = new Map<string, SubagentCatalogItem[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

export async function listSubagents(input: CatalogInput) {
  return buildCatalog(input);
}

export async function buildCatalog(
  {
    projectId,
    projectRoot,
    grants = [],
    workingDirectory = projectRoot,
    profiles,
    mode,
    userAgentsDir = process.env.ATELIER_USER_CLAUDE_AGENTS_DIR ??
      join(homedir(), '.claude', 'agents'),
  }: CatalogInput,
  proposed?: { source: 'project_file' | 'user_file'; location: string; name: string },
  definitions?: Map<string, NonNullable<ReturnType<typeof parseNativeAgent>>>,
) {
  const fold = (value: string) => value.normalize('NFC').toLowerCase();
  let occupied = false;
  const scan = await scanSubagentFiles(
    projectRoot,
    workingDirectory,
    userAgentsDir,
    proposed
      ? (source, location) => {
          if (source === proposed.source && fold(location) === fold(proposed.location))
            occupied = true;
        }
      : undefined,
  );
  const issues: SubagentIssue[] = scan.issues.map((i) => ({
    ...i,
    location: publicText(i.location),
  }));
  const projectFilesComplete =
    scan.issues.length > 0 &&
    scan.issues.every((i) => i.source === 'user_file' && i.code === 'SYMLINK_REJECTED');
  const candidates: SubagentCatalogItem[] = [];
  const diagnostic = (
    item: Pick<SubagentCatalogItem, 'source' | 'location'>,
    code: SubagentIssue['code'],
  ) => {
    issues.push({ source: item.source, location: publicText(item.location), code });
  };
  const add = (item: SubagentCatalogItem) => {
    if (item.source !== 'builtin' && isReservedAgentName(item.name)) {
      diagnostic(item, 'RESERVED_NAME');
      return;
    }
    candidates.push(item);
  };
  const idFor = (source: SubagentCatalogItem['source'], key: string) =>
    sourceId(projectId, source, key);
  for (const role of builtins) {
    add({
      id: idFor('builtin', role.name),
      name: role.name,
      slug: role.name,
      sdkName: role.name,
      description: role.description,
      location: role.name,
      source: 'builtin',
      version: fingerprint(JSON.stringify(role)),
      invocation: 'auto',
      hasUnmappedFields: false,
      ...previewTools({ mode, tools: role.tools }),
    });
  }
  for (const card of profiles) {
    if (card.projectId !== projectId || card.archived) continue;
    const source = 'project_profile';
    const location = card.id;
    if (card.issues.length) {
      diagnostic({ source, location }, 'PROFILE_UNAVAILABLE');
      continue;
    }
    const ref = profileReference(card);
    add({
      source,
      location,
      ...ref,
      sdkName: ref.slug,
      description: publicText(card.config.description).slice(0, 300),
      invocation: card.config.allowAutoDelegate && canAutoDelegate(card.config) ? 'auto' : 'manual',
      hasUnmappedFields: Boolean(card.config.skills.length || card.config.mcp.length),
      ...previewTools({ mode, profile: card.config }),
    });
  }
  const ranks = new Map<string, number>();
  for (const file of scan.files) {
    const { source, location } = file;
    let data;
    try {
      data = parseNativeAgent(file.text);
    } catch {
      diagnostic(file, 'INVALID_FRONTMATTER');
      continue;
    }
    if (!data) continue;
    const id = idFor(source, location);
    const name = publicText(data.name);
    if (name !== data.name) {
      diagnostic(file, 'INVALID_FRONTMATTER');
      continue;
    }
    definitions?.set(id, data);
    const autoEligible =
      source === 'project_file' &&
      location.startsWith('.claude/agents/') &&
      publicText(location) === location &&
      eligibleFile(data);
    ranks.set(id, source === 'project_file' ? file.distance : Number.MAX_SAFE_INTEGER);
    add({
      source,
      id,
      location: publicText(location),
      version: fingerprint(data.raw),
      name,
      slug: alias(name, id),
      sdkName: alias(name, id),
      description: publicText(data.description).slice(0, 300),
      ...(data.model ? { model: publicText(data.model) } : {}),
      ...(autoEligible ? { autoEligible: true } : {}),
      invocation:
        autoEligible && grants.some((g) => g.id === id && g.version === fingerprint(data.raw))
          ? 'auto'
          : 'manual',
      hasUnmappedFields: data.hasUnmappedFields,
      ...previewTools({ mode, tools: data.tools, disallowedTools: data.disallowedTools }),
    });
  }
  if (proposed) {
    const slug = alias(proposed.name, idFor(proposed.source, proposed.location));
    const conflict =
      candidates.some((item) => fold(item.name) === fold(proposed.name) || item.slug === slug) ||
      profiles.some(
        (card) =>
          card.projectId === projectId &&
          !card.archived &&
          fold(card.config.name) === fold(proposed.name),
      );
    if (
      occupied ||
      conflict ||
      (scan.issues.length && !(proposed.source === 'project_file' && projectFilesComplete)) ||
      publicText(proposed.name) !== proposed.name
    )
      throw new AppError(
        'SUBAGENT_CONFLICT',
        '目录不完整、名称有歧义或文件已存在，请检查后重试。',
        409,
      );
  }
  const resolved: SubagentCatalogItem[] = [];
  for (const group of groupBy(candidates, (item) =>
    item.name.normalize('NFC').toLowerCase(),
  ).values()) {
    if (group.length === 1) {
      resolved.push(...group);
      continue;
    }
    const rank = (item: SubagentCatalogItem) => ranks.get(item.id) ?? -1;
    const nearest = Math.min(...group.map(rank));
    const best = group.filter((i) => rank(i) === nearest);
    const winner = nearest >= 0 && best.length === 1 ? best[0] : undefined;
    for (const item of group) {
      if (item === winner) resolved.push(item);
      else diagnostic(item, winner ? 'SHADOWED' : 'AMBIGUOUS_NAME');
    }
  }
  const items: SubagentCatalogItem[] = [];
  for (const group of groupBy(resolved, (i) => i.slug).values()) {
    for (const item of group) {
      if (group.length > 1) {
        diagnostic(item, 'AMBIGUOUS_NAME');
        continue;
      }
      if (!item.tools.length) diagnostic(item, 'NO_TOOLS');
      if (item.missingTools.length) diagnostic(item, 'MISSING_TOOLS');
      if (item.hasUnmappedFields) diagnostic(item, 'UNMAPPED_FIELDS');
      items.push(item);
    }
  }
  items.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return subagentCatalogResponseSchema.parse({
    projectId,
    mode,
    items,
    issues,
    previewOnly: true,
    complete: !scan.issues.length,
    // Rejected personal symlinks are never candidates and cannot shadow a project file.
    ...(projectFilesComplete ? { projectFilesComplete: true } : {}),
  });
}
