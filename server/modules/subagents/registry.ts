/**
 * @file 合并项目、个人、Profile 与内置子代理的只读预览。
 * @implementation 来源和内容版本独立标识，先按原名消歧再检查短名，拒绝覆盖保留项及歧义回退。
 * @updated 2026-12-31T21:30:00+08:00
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fingerprint } from '#server/infra/attachments/path-policy.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { AgentCard, Mode } from '#shared/agents.js';
import {
  subagentCatalogResponseSchema,
  subagentSlugSchema,
  type SubagentCatalogItem,
  type SubagentIssue,
} from '#shared/subagents/schema.js';
import { scanSubagentFiles } from './file-loader.js';
import { parseNativeAgent } from './native.js';
import { previewTools } from './tool-preview.js';

interface CatalogInput {
  projectId: string;
  projectRoot: string;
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

export async function listSubagents({
  projectId,
  projectRoot,
  workingDirectory = projectRoot,
  profiles,
  mode,
  userAgentsDir = process.env.ATELIER_USER_CLAUDE_AGENTS_DIR ??
    join(homedir(), '.claude', 'agents'),
}: CatalogInput) {
  const scan = await scanSubagentFiles(projectRoot, workingDirectory, userAgentsDir);
  const issues: SubagentIssue[] = scan.issues.map((i) => ({
    ...i,
    location: publicText(i.location),
  }));
  const candidates: SubagentCatalogItem[] = [];
  const diagnostic = (
    item: Pick<SubagentCatalogItem, 'source' | 'location'>,
    code: SubagentIssue['code'],
  ) => {
    issues.push({ source: item.source, location: publicText(item.location), code });
  };
  const add = (item: SubagentCatalogItem) => {
    if (item.source !== 'builtin' && /^(?:atelier-|snippet-architect$)/i.test(item.name)) {
      diagnostic(item, 'RESERVED_NAME');
      return;
    }
    candidates.push(item);
  };
  const idFor = (source: SubagentCatalogItem['source'], key: string) =>
    fingerprint(JSON.stringify([projectId, source, key]));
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
    const id = idFor(source, location);
    const name = publicText(card.config.name);
    add({
      source,
      id,
      location,
      version: card.revisionId,
      name,
      slug: alias(name, id),
      sdkName: alias(name, id),
      description: publicText(card.config.description).slice(0, 300),
      invocation: 'manual',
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
      invocation: 'manual',
      hasUnmappedFields: data.hasUnmappedFields,
      ...previewTools({ mode, tools: data.tools, disallowedTools: data.disallowedTools }),
    });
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
  });
}
