/**
 * @file 提供普通项目会话的持久角色管理和按版本加载。
 * @implementation 工作台与运行时共享原生发布器；模型仅收公开版本回执，宿主在发布和派发前复核授权。
 * @updated 2027-01-02T14:00:00+08:00
 */
import { z } from 'zod';
import type { Mode } from '#shared/agents.js';
import { AppError } from '#shared/errors.js';
import {
  subagentSlugSchema,
  type SubagentBindings,
  type SubagentCatalogItem,
} from '#shared/subagents/schema.js';
import type { Store } from '#server/store.js';
import { createSubagentCreationService } from './creation/service.js';
import { changed, eligibleGrantRole, setAutoSubagentGrant } from './grant-service.js';
import { listSubagents } from './registry.js';
import { resolveRunSubagents } from './resolve-run.js';

const description = z.string().trim().min(1).max(1000);
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const target = { id: fingerprint, version: fingerprint };
export const teamRoleInputSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({
    action: z.literal('create'),
    name: subagentSlugSchema,
    description,
    instructions: z.string().trim().min(1).max(32_000),
    tools: z
      .array(z.enum(['Read', 'Glob', 'Grep']))
      .min(1)
      .max(3)
      .optional(),
    enable: z.boolean().optional(),
  }),
  z.strictObject({ action: z.literal('update'), ...target, description }),
  z.strictObject({ action: z.literal('enable'), ...target }),
  z.strictObject({ action: z.literal('revoke'), ...target }),
]);
export type TeamRoleInput = z.infer<typeof teamRoleInputSchema>;
export type TeamRoleApproval = {
  action: Exclude<TeamRoleInput['action'], 'list'>;
  projectId: string;
  version: string;
  id?: string;
  name?: string;
  target?: string;
  digest?: string;
  baseVersion?: string;
  enable?: boolean;
  tools?: readonly string[];
  before?: string;
  after?: string;
};
type Context = { projectId: string; mode: Mode; signal?: AbortSignal };
type LoadContext = Context & { workingDirectory: string; parentTools: readonly string[] };
type CreationHost = Parameters<typeof createSubagentCreationService>[0];
type Creation = ReturnType<typeof createSubagentCreationService>;
type Host = CreationHost & { store: Pick<Store, 'get' | 'update'> };
const creationServices = new WeakMap<Host['store'], Creation>();

export function projectRoleCreation({ store, ...host }: Host) {
  const existing = creationServices.get(store);
  if (existing) return existing;
  const creation = createSubagentCreationService(host);
  creationServices.set(store, creation);
  return creation;
}

function publicRole({
  id,
  version,
  source,
  slug,
  name,
  description,
  tools,
  invocation,
  autoEligible,
}: SubagentCatalogItem) {
  return { id, version, source, slug, name, description, tools, invocation, autoEligible };
}

export function createTeamRoleService(host: Host) {
  const { store, resolveProjectRoot, listProfiles } = host;
  const creation = projectRoleCreation(host);
  const getRoot = (projectId: string) => {
    const projectRoot = resolveProjectRoot(projectId);
    if (!projectRoot || !store.get('projects', projectId).available)
      throw new AppError('NOT_FOUND', '项目无法访问。', 404);
    return projectRoot;
  };
  const grants = (projectId: string) => store.get('projects', projectId).autoSubagents ?? [];
  const catalog = (context: Context, projectRoot: string) =>
    listSubagents({
      projectId: context.projectId,
      projectRoot,
      mode: context.mode,
      profiles: listProfiles(context.projectId),
      grants: grants(context.projectId),
    });
  async function list(context: Context) {
    const projectRoot = getRoot(context.projectId);
    const result = await catalog(context, projectRoot);
    context.signal?.throwIfAborted();
    if (getRoot(context.projectId) !== projectRoot) throw changed();
    return {
      complete: Boolean(result.complete || result.projectFilesComplete),
      roles: result.items.filter((item) => item.source === 'project_file').map(publicRole),
    };
  }

  async function mutate(
    raw: unknown,
    context: Context,
    approve: (operation: TeamRoleApproval) => Promise<boolean>,
  ) {
    const input = teamRoleInputSchema.parse(raw);
    if (input.action === 'list') return list(context);
    if (context.mode !== 'edit')
      throw new AppError('FORBIDDEN', '仅编辑模式可以管理持久角色。', 403);
    context.signal?.throwIfAborted();
    const projectId = context.projectId;
    const projectRoot = getRoot(projectId);
    const check = () => {
      context.signal?.throwIfAborted();
      if (getRoot(projectId) !== projectRoot) throw changed();
    };
    const reviewed = async (metadata: Omit<TeamRoleApproval, 'action' | 'projectId'>) => {
      check();
      const decision = await approve({ ...metadata, action: input.action, projectId });
      check();
      return decision;
    };
    const load = async () => {
      const result = await catalog(context, projectRoot);
      check();
      return result;
    };
    const setGrant = (target: Target, enabled: boolean) =>
      setAutoSubagentGrant(store, { ...context, projectRoot }, { ...target, enabled }, load);

    if (input.action === 'create') {
      const { name, description, instructions, tools, enable } = input;
      const { target, version, reloaded } = await creation.createWithApproval(
        {
          scope: 'project',
          file: `${name}.md`,
          draft: { kind: 'fields', name, description, instructions, tools, model: 'inherit' },
        },
        context,
        (metadata) => reviewed({ ...metadata, enable }),
      );
      const saved = { saved: true, slug: name, version, enableRequested: enable === true };
      try {
        check();
        const result = await load();
        const role = result.items.find(
          (item) =>
            item.source === 'project_file' &&
            item.location === target &&
            item.version === version &&
            item.name === name,
        );
        if (!role || !(result.complete || result.projectFilesComplete))
          return { ...saved, reloaded: false, enabled: false };
        if (enable) await setGrant(role, true);
        return {
          ...saved,
          reloaded: true,
          enabled: Boolean(enable),
          role: publicRole({
            ...role,
            invocation: enable ? 'auto' : role.invocation,
          }),
        };
      } catch {
        return { ...saved, reloaded, enabled: false };
      }
    }
    if (input.action === 'update') {
      const { id, version, description } = input;
      const item = (await load()).items.find(
        (role) => role.source === 'project_file' && role.id === id && role.version === version,
      );
      if (!item) throw changed();
      const updated = await creation.updateDescription(
        { id, version, description },
        context,
        (next) =>
          reviewed({
            ...next,
            id,
            baseVersion: version,
            name: item.name,
            tools: item.tools,
          }),
      );
      return { id, ...updated };
    }
    const enabled = input.action === 'enable';
    const { id, version } = input;
    const role = enabled ? eligibleGrantRole(await load(), input) : undefined;
    const grant = grants(projectId).find((item) => item.id === id && item.version === version);
    if (!(await reviewed({ id, version, name: role?.name ?? grant?.slug, tools: role?.tools })))
      throw new AppError('FORBIDDEN', '用户未授权更改角色授权。', 403);
    const result = await setGrant({ id, version, slug: role?.slug }, enabled);
    return {
      ...result,
      id,
      version,
      ...(role && { role: publicRole({ ...role, invocation: 'auto' }) }),
    };
  }

  async function loadGrantedRole(context: LoadContext, ref: SubagentBindings[number]) {
    if (ref.source !== 'project_file' || process.env.ATELIER_DISABLE_SUBAGENTS === '1')
      throw changed();
    const projectRoot = getRoot(context.projectId);
    const result = await resolveRunSubagents({
      ...context,
      projectRoot,
      prompt: '',
      expectedBindings: [ref],
      listProfiles,
      grants: () => grants(context.projectId),
    });
    const definition = result.agents[ref.slug];
    const identity = result.identities.get(ref.slug);
    const checkRole = result.guards.get(ref.slug);
    if (!definition || !identity || !checkRole) throw changed();
    const verify = () => {
      context.signal?.throwIfAborted();
      if (getRoot(context.projectId) !== projectRoot) throw changed();
      checkRole();
    };
    verify();
    return { definition, identity, verify };
  }
  return { list, mutate, loadGrantedRole };
}

type Target = Pick<SubagentBindings[number], 'id' | 'version'> & { slug?: string };
export type TeamRoleOperationResult = Awaited<
  ReturnType<ReturnType<typeof createTeamRoleService>['mutate']>
>;
