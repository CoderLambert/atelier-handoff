/**
 * @file 从本轮用户正文和同次目录扫描解析实际 SDK 角色。
 * @implementation 同次扫描复核点名、编译只读工具；仅向宿主传递每个 Profile 的身份复核与附件授权。
 * @updated 2027-01-01T00:34:00+08:00
 */
import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import type { AgentCard, Mode } from '#shared/agents.js';
import { agentMentions } from '#shared/subagents/mentions.js';
import type { SubagentBindings } from '#shared/subagents/schema.js';
import { assertSubagentBindings, pinProfiles, selectBindings } from './bindings.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { buildCatalog } from './registry.js';
import type { parseNativeAgent } from './native.js';
import { previewTools } from './tool-preview.js';

interface RunInput {
  projectId: string;
  projectRoot: string;
  workingDirectory: string;
  prompt: string;
  mode: Mode;
  parentTools: readonly string[];
  expectedBindings?: SubagentBindings;
  listProfiles?: (projectId: string) => readonly AgentCard[];
}
const readTools = new Set(['Read', 'Glob', 'Grep']);
export async function resolveRunSubagents(input: RunInput) {
  const requested = [...new Set(agentMentions(input.prompt).map((m) => m.slug))];
  const agents: Record<string, AgentDefinition> = {};
  const identities = new Map<
    string,
    { displayName: string; roleVersion: string; roleSource: string }
  >();
  const unavailable: string[] = [];
  const profileGuards = new Map<string, { verify: () => void; attachments: boolean }>();
  const result = { requested, unavailable, agents, identities, profileGuards };
  if (!requested.length) return result;
  const definitions = new Map<string, NonNullable<ReturnType<typeof parseNativeAgent>>>();
  const { profiles, verify, verifyRole } = pinProfiles(
    requested,
    () => input.listProfiles?.(input.projectId) ?? [],
  );
  const catalog = await buildCatalog({ ...input, profiles }, undefined, definitions);
  verify();
  if (input.expectedBindings !== undefined) {
    assertSubagentBindings(input.expectedBindings, selectBindings(catalog, requested));
  }
  for (const slug of requested) {
    if (slug === 'atelier-explore' || slug === 'atelier-worker') continue;
    const item = catalog.items.find((i) => i.slug === slug);
    if (
      !catalog.complete ||
      !item ||
      item.source === 'builtin' ||
      item.hasUnmappedFields ||
      Object.hasOwn(Object.prototype, slug)
    ) {
      unavailable.push(slug);
      continue;
    }
    const file = definitions.get(item.id);
    const profile =
      item.source === 'project_profile'
        ? profiles.find(
            (p) =>
              p.id === item.location &&
              p.projectId === input.projectId &&
              p.revisionId === item.version &&
              !p.archived &&
              !p.issues.length,
          )
        : undefined;
    const prompt = file?.instructions ?? profile?.config.instructions.trim();
    const { tools } = previewTools({
      mode: 'readonly',
      tools: item.tools,
      parentTools: input.parentTools.filter((name) => readTools.has(name)),
    });
    const model = file?.model;
    if (
      !prompt ||
      redactSecrets(prompt, 'diagnostic') !== prompt ||
      !tools.length ||
      (file?.maxTurns ?? 1) > 100 ||
      (model !== undefined &&
        model !== 'inherit' &&
        model !== 'sonnet' &&
        model !== 'opus' &&
        model !== 'haiku')
    ) {
      unavailable.push(slug);
      continue;
    }
    if (profile) {
      profileGuards.set(slug, {
        verify: () => verifyRole(slug),
        attachments: profile.config.capabilities.includes('attachments'),
      });
    }
    agents[slug] = {
      description: item.description || item.name,
      prompt,
      tools,
      omitClaudeMd: true,
      ...(model ? { model } : {}),
      ...(file?.maxTurns ? { maxTurns: file.maxTurns } : {}),
    };
    identities.set(slug, {
      displayName: item.name,
      roleVersion: item.version,
      roleSource: item.source,
    });
  }
  return result;
}
