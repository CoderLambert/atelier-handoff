/**
 * @file 固定显式点名的角色身份，防止队列等待或 SDK 启动期间同名换源。
 * @implementation 固定点名和可选候选的身份；队列重放重新核对点名，沿用已接收的可选快照。
 * @updated 2027-01-02T14:00:00+08:00
 */
import { isDeepStrictEqual } from 'node:util';
import { AppError } from '#shared/errors.js';
import { agentMentions } from '#shared/subagents/mentions.js';
import type { SubagentBindings } from '#shared/subagents/schema.js';
import { listSubagents, profileReference } from './registry.js';
import { canAutoDelegate, type AgentCard } from '#shared/agents.js';
import type { Run, Session } from '#shared/types.js';

type Catalog = Awaited<ReturnType<typeof listSubagents>>;

export function selectBindings(catalog: Catalog, requested: readonly string[]): SubagentBindings {
  const names = new Set(requested);

  return catalog.items
    .filter(
      (item) =>
        names.has(item.slug) &&
        (catalog.complete || (catalog.projectFilesComplete && item.source === 'project_file')),
    )
    .map(({ slug, id, source, version }) => ({ slug, id, source, version }));
}

// Only compare the requested names. Publishing an unrelated role must not interrupt a run.
export function pinProfiles(
  names: readonly string[],
  list: () => readonly AgentCard[],
  profiles = list(),
) {
  const requested = new Set(names);
  const refs = (cards: readonly AgentCard[]) =>
    cards
      .filter((card) => !card.archived && !card.issues.length)
      .map(profileReference)
      .filter((ref) => requested.has(ref.slug))
      .map((ref) => ({ ...ref, source: 'project_profile' as const }));
  const expected = refs(profiles);
  return {
    profiles,
    verify: () => assertSubagentBindings(expected, refs(list())),
    verifyRole(slug: string) {
      const matches = (ref: (typeof expected)[number]) => ref.slug === slug;
      assertSubagentBindings(expected.filter(matches), refs(list()).filter(matches));
    },
  };
}

/** Capture the Profile versions synchronously, before workspace resolution can yield. */
export function prepareSubagentBindings(
  request: Pick<Run, 'purpose' | 'mode' | 'scheduleMeta'> & { text: string; advisorId?: string },
  session: Pick<Session, 'agentRevisionId' | 'origin'>,
  executor: Run['executor'],
  list: () => readonly AgentCard[],
  grants: SubagentBindings = [],
) {
  const investigation =
    request.purpose === 'plan-proposal' &&
    request.mode === 'readonly' &&
    executor === 'project-v1' &&
    process.env.ATELIER_ENABLE_PLAN_SUBAGENTS === '1' &&
    process.env.ATELIER_DISABLE_SUBAGENTS !== '1';
  if (
    (request.purpose && !investigation) ||
    request.scheduleMeta ||
    request.advisorId ||
    session.agentRevisionId ||
    session.origin === 'schedule' ||
    (request.mode !== 'readonly' && executor !== 'native-v1' && executor !== 'project-v1')
  )
    return undefined;
  const names = agentMentions(request.text).map((m) => m.slug);
  const automatic = !names.length;
  const canSelectCandidates =
    !investigation &&
    (executor === 'project-v1' || executor === 'native-v1') &&
    process.env.ATELIER_DISABLE_SUBAGENTS !== '1';
  if (automatic && !canSelectCandidates) return undefined;
  const initial = list();
  const candidates = canSelectCandidates
    ? [
        ...grants.filter((g) => g.source === 'project_file'),
        ...initial
          .filter(
            (c) =>
              !c.archived &&
              !c.issues.length &&
              c.config.allowAutoDelegate &&
              canAutoDelegate(c.config),
          )
          .map((c) => ({ ...profileReference(c), source: 'project_profile' })),
      ]
    : [];
  const requested = new Set(names);
  const pinned = pinProfiles(names, list, initial);
  return {
    automatic,
    verify: () => {
      if (!automatic) pinned.verify();
    },
    async resolve(
      input: Omit<Parameters<typeof listSubagents>[0], 'profiles'>,
      queued?: { subagentBindings?: SubagentBindings },
    ) {
      if (!names.length && !candidates.length) return undefined;
      const catalog = await listSubagents({ ...input, profiles: pinned.profiles });
      if (!automatic) pinned.verify();
      const selected = selectBindings(catalog, names);
      const optional = queued
        ? (queued.subagentBindings ?? []).filter((item) => !requested.has(item.slug))
        : selectBindings(
            catalog,
            candidates.map((item) => item.slug),
          ).filter(
            (item) =>
              !requested.has(item.slug) &&
              candidates.some(
                (candidate) =>
                  candidate.source === item.source &&
                  candidate.id === item.id &&
                  candidate.version === item.version &&
                  candidate.slug === item.slug,
              ),
          );
      return [...selected, ...optional].sort((a, b) =>
        a.slug < b.slug ? -1 : Number(a.slug > b.slug),
      );
    },
  };
}

export function assertSubagentBindings(
  expected: SubagentBindings | undefined,
  current: SubagentBindings | undefined,
) {
  if (!isDeepStrictEqual(expected, current))
    throw new AppError(
      'SUBAGENT_BINDING_CHANGED',
      '点名的子代理已变化或缺少身份快照，请撤回后重新发送。',
      409,
    );
}
