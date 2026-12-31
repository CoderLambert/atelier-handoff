/**
 * @file 按需诊断项目知识并维护本项目批准的手动技能。
 * @implementation 重新检查插件与项目范围，审批绑定受管版本和保护状态，软归档及恢复同事务更新全局库与项目账本。
 * @updated 2027-01-01T02:17:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { projectMemoryPluginId } from '#shared/run/memory.js';
import {
  curatorActionSchema,
  curatorViewSchema,
  type CuratorAction,
} from '#shared/memory/curator.js';
import type { ExperienceView } from '#shared/memory/experience.js';
import { inspectMarkdown } from '#server/infra/skills/extensions.js';
import type { ExternalPluginWorkerHost } from '#server/modules/plugins/index.js';
import { approvedProjectMemoryDigest } from '../project-preview.js';
import type { createSkillEvolution } from '../evolution/service.js';
import { digest, workflowCatalog, managedSkill, skillSignature } from '../evolution/catalog.js';
import { analyzeKnowledge } from './analyze.js';

type Deps = Parameters<typeof createSkillEvolution>[0] & {
  pluginLifecycle?: Parameters<typeof approvedProjectMemoryDigest>[0];
  externalPluginWorkerHost?: Pick<ExternalPluginWorkerHost, 'call'>;
  isShuttingDown?: () => boolean;
};
function stale(): never {
  throw new AppError('MEMORY_CURATOR_STALE', '知识或 Skill 已更改，请重新核对。', 409);
}
const age = 90 * 86400000;
export function createCurator(deps: Deps, now = Date.now) {
  const { store, externalPluginWorkerHost: host, pluginLifecycle: lifecycle } = deps;
  const repo = store.repos.memorySkills;
  function path(project: string) {
    const p = store.get('projects', project);
    if (!p.available || deps.isShuttingDown?.()) stale();
    return p.path;
  }
  async function inspect(project: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const root = path(project);
    const approved = () => lifecycle && approvedProjectMemoryDigest(lifecycle, project);
    const expectedDigest = approved();
    let raw: unknown;
    if (host && expectedDigest) {
      try {
        raw = await host.call(
          projectMemoryPluginId,
          'memory.list',
          {},
          { projectId: project, expectedDigest, timeoutMs: 2500, signal },
        );
      } catch {
        signal.throwIfAborted();
      }
    }
    const experience = await deps.memory.experience.read(project);
    signal.throwIfAborted();
    if (path(project) !== root || expectedDigest !== approved()) stale();
    return { root, experience, raw, expectedDigest };
  }
  function prepare(
    project: string,
    input: { root: string; experience: ExperienceView; raw: unknown; expectedDigest?: string },
  ) {
    if (input.root !== path(project)) stale();
    const ledger = repo.read(project);
    if (!ledger) stale();
    const { catalog, global } = workflowCatalog(deps, project, ledger);
    const analysis = analyzeKnowledge(
      input.raw,
      catalog,
      store.repos.memoryLearning.read(project)?.choices ?? [],
    );
    const skills = ledger.records.map((record) => {
      const item = managedSkill(record, global.get(record.id));
      const lastUsedAt = record.usage?.lastUsedAt ?? null;
      return {
        id: record.id,
        name: record.name,
        version: record.version,
        pinned: !!record.pinned,
        archived: record.archived,
        managed: !!item,
        uses: record.usage?.count ?? 0,
        lastUsedAt,
        idle: Boolean(
          item &&
          !record.archived &&
          !record.pinned &&
          now() - Math.max(lastUsedAt ?? 0, record.updatedAt) >= age,
        ),
        body: item ? inspectMarkdown(item.body).text : '',
      };
    });
    const experiences = input.experience.entries.flatMap(
      ({ sessionId, runId, status, verifiedAt }) =>
        status === 'current' ? [] : [{ sessionId, runId, status, verifiedAt }],
    );
    const state = {
      revision: ledger.revision,
      available: input.raw !== undefined,
      partial: analysis.partial || Boolean(input.expectedDigest && input.raw === undefined),
      findings: analysis.findings,
      experiences,
      skills,
    };
    const view = curatorViewSchema.parse({
      ...state,
      snapshot: digest([project, input.root, input.expectedDigest, ledger, state, catalog]),
    });
    return { ledger, global, view };
  }
  async function read(project: string, signal: AbortSignal) {
    return prepare(project, await inspect(project, signal)).view;
  }
  async function apply(project: string, provided: CuratorAction, signal: AbortSignal) {
    const action = curatorActionSchema.parse(provided);
    const input = await inspect(project, signal);
    return store.transaction(() => {
      signal.throwIfAborted();
      const { ledger, global, view } = prepare(project, input);
      if (action.snapshot !== view.snapshot || action.revision !== ledger.revision) stale();
      const record = ledger.records.find((r) => r.id === action.id);
      if (!record) stale();
      const item = managedSkill(record, global.get(action.id));
      if (!item) stale();
      if (action.action === 'pin' || action.action === 'unpin') {
        const pinned = action.action === 'pin';
        if (record.archived || !!record.pinned === pinned) stale();
        record.pinned = pinned;
      } else {
        const enabled = action.action === 'restore';
        if (record.pinned || record.archived !== enabled) stale();
        const updated = deps.extensions.saveGlobalSkill(
          { version: item.version, enabled },
          item.id,
        );
        const fingerprint = skillSignature(updated);
        if (
          !fingerprint ||
          updated.kind !== 'skill' ||
          updated.enabled !== enabled ||
          updated.body !== item.body ||
          updated.name !== item.name ||
          updated.description !== item.description
        )
          stale();
        Object.assign(record, {
          version: updated.version,
          archived: !enabled,
          fingerprint,
          updatedAt: now(),
        });
      }
      ledger.revision++;
      if (!repo.write(project, ledger)) stale();
      return prepare(project, input).view;
    });
  }
  return { read, apply };
}
