/**
 * @file 从本轮用户正文和同次目录扫描解析实际 SDK 角色。
 * @implementation 同次扫描严格复核点名，并按当前有效授权和入队快照装配可选的只读候选。
 * @updated 2027-01-02T14:00:00+08:00
 */
import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import { canAutoDelegate, type AgentCard, type Mode } from '#shared/agents.js';
import { agentMentions } from '#shared/subagents/mentions.js';
import type { SubagentBindings } from '#shared/subagents/schema.js';
import { assertSubagentBindings, pinProfiles, selectBindings } from './bindings.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { buildCatalog } from './registry.js';
import type { parseNativeAgent } from './native.js';
import { eligibleFile, fileGuard } from './auto-grants.js';
import { previewTools } from './tool-preview.js';

interface RunInput {
  projectId: string;
  projectRoot: string;
  workingDirectory: string;
  prompt: string;
  mode: Mode;
  parentTools: readonly string[];
  grants?: () => SubagentBindings;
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
  const required = new Set(requested);
  const optionalNames = input.grants ? (input.expectedBindings ?? []).map((b) => b.slug) : [];
  const names = new Set([...requested, ...optionalNames]);
  const guards = new Map<string, () => void>();
  const automatic: string[] = [];
  const result = { requested, unavailable, agents, identities, profileGuards, automatic, guards };
  if (!names.size) return result;
  const definitions = new Map<string, NonNullable<ReturnType<typeof parseNativeAgent>>>();
  const { profiles, verifyRole } = pinProfiles(
    [...names],
    () => input.listProfiles?.(input.projectId) ?? [],
  );
  const catalog = await buildCatalog(
    { ...input, profiles, grants: input.grants?.() },
    undefined,
    definitions,
  );
  if (requested.length && input.expectedBindings !== undefined) {
    for (const slug of requested) verifyRole(slug);
    assertSubagentBindings(
      input.expectedBindings.filter((binding) => required.has(binding.slug)),
      selectBindings(catalog, requested),
    );
  }
  for (const slug of names) {
    const optional = !required.has(slug);
    if (slug === 'atelier-explore' || slug === 'atelier-worker') continue;
    const item = catalog.items.find((i) => i.slug === slug);
    if (
      (!catalog.complete && !(catalog.projectFilesComplete && item?.source === 'project_file')) ||
      !item ||
      (optional &&
        !input.expectedBindings?.some(
          (b) =>
            b.slug === slug &&
            b.id === item.id &&
            b.source === item.source &&
            b.version === item.version,
        )) ||
      item.source === 'builtin' ||
      item.hasUnmappedFields ||
      Object.hasOwn(Object.prototype, slug)
    ) {
      if (!optional) unavailable.push(slug);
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
      if (!optional) unavailable.push(slug);
      continue;
    }
    if (optional) {
      if (profile) {
        if (!profile.config.allowAutoDelegate || !canAutoDelegate(profile.config)) continue;
        try {
          verifyRole(slug);
        } catch {
          continue;
        }
      } else {
        const grant = () =>
          input
            .grants?.()
            .some(
              (g) =>
                g.id === item.id &&
                g.version === item.version &&
                g.source === 'project_file' &&
                g.slug === slug,
            );
        if (!file || item.source !== 'project_file' || !eligibleFile(file) || !grant()) continue;
        guards.set(slug, fileGuard(input.projectRoot, item.location, item.version, grant));
      }
      automatic.push(slug);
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
