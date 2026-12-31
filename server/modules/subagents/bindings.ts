/**
 * @file 固定显式点名的角色身份，防止队列等待或 SDK 启动期间同名换源。
 * @implementation 普通点名与开关允许的只读提案在接收时固定引用；按整轮或单角色复核有效 Profile 身份。
 * @updated 2027-01-01T00:34:00+08:00
 */
import { isDeepStrictEqual } from 'node:util';
import { AppError } from '#shared/errors.js';
import { agentMentions } from '#shared/subagents/mentions.js';
import type { SubagentBindings } from '#shared/subagents/schema.js';
import { listSubagents, profileReference } from './registry.js';
import type { AgentCard } from '#shared/agents.js';
import type { Run, Session } from '#shared/types.js';

type Catalog = Awaited<ReturnType<typeof listSubagents>>;

export function selectBindings(catalog: Catalog, requested: readonly string[]): SubagentBindings {
  const names = new Set(requested);
  if (!catalog.complete) return [];
  return catalog.items
    .filter((item) => names.has(item.slug))
    .map(({ slug, id, source, version }) => ({ slug, id, source, version }));
}

// Only compare the requested names. Publishing an unrelated role must not interrupt a run.
export function pinProfiles(names: readonly string[], list: () => readonly AgentCard[]) {
  const requested = new Set(names);
  const profiles = list();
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
    (request.mode !== 'readonly' && executor !== 'native-v1')
  )
    return undefined;
  const names = agentMentions(request.text).map((m) => m.slug);
  if (!names.length) return undefined;
  const pinned = pinProfiles(names, list);
  return {
    verify: pinned.verify,
    async resolve(input: Omit<Parameters<typeof listSubagents>[0], 'profiles'>) {
      const catalog = await listSubagents({ ...input, profiles: pinned.profiles });
      pinned.verify();
      return selectBindings(catalog, names);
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
