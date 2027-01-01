/**
 * @file 维护项目文件角色的内容版本授权。
 * @implementation HTTP 确认和运行时审批共用目录核验、文件复核与项目单写者。
 * @updated 2027-01-02T14:00:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type { SubagentBindings } from '#shared/subagents/schema.js';
import type { Store } from '#server/store.js';
import { fileGuard } from './auto-grants.js';
import { listSubagents } from './registry.js';

export function changed() {
  return new AppError(
    'SUBAGENT_BINDING_CHANGED',
    '该角色已变更、授权已撤销或不符合自动委派要求。',
    409,
  );
}

type Catalog = Awaited<ReturnType<typeof listSubagents>>;
type Target = Pick<SubagentBindings[number], 'id' | 'version'> & { slug?: string };

export function eligibleGrantRole(catalog: Catalog, target: Target) {
  const role = catalog.items.find(
    (item) =>
      item.source === 'project_file' &&
      item.id === target.id &&
      item.version === target.version &&
      (target.slug === undefined || target.slug === item.slug),
  );
  if (
    !role ||
    !(catalog.complete || catalog.projectFilesComplete) ||
    !role.autoEligible ||
    !role.tools.length
  )
    throw changed();
  return role;
}

export async function setAutoSubagentGrant(
  store: Pick<Store, 'get' | 'update'>,
  context: { projectId: string; projectRoot: string; signal?: AbortSignal },
  input: Target & { enabled: boolean },
  load: () => Promise<Catalog>,
) {
  const { projectId, projectRoot, signal } = context;
  const role = input.enabled ? eligibleGrantRole(await load(), input) : undefined;
  signal?.throwIfAborted();
  const project = store.get('projects', projectId);
  if (project.path !== projectRoot) throw changed();
  const current = project.autoSubagents ?? [];
  if (role) {
    fileGuard(projectRoot, role.location, role.version, () => true)();
    const next = current.filter((grant) => grant.id !== role.id);
    next.push({ id: role.id, version: role.version, slug: role.slug, source: 'project_file' });
    store.update('projects', projectId, { autoSubagents: next });
  } else {
    const kept = current.filter(
      (grant) => grant.id !== input.id || grant.version !== input.version,
    );
    if (kept.length !== current.length)
      store.update('projects', projectId, { autoSubagents: kept });
  }
  return { enabled: input.enabled };
}
