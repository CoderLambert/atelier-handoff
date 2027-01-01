/**
 * @file 汇集规则顾问预览的项目证据和宿主可用目录。
 * @implementation 包含项目学习版本。固定受信 Worker 并复核项目会话，按运行授权快照筛选片段，以目录版本及作用域绑定预览。
 * @updated 2027-01-01T02:41:00+08:00
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AgentProfiles } from '#server/infra/agent/profiles.js';
import type { SkillInheritance } from '#server/infra/skills/inheritance.js';
import type { AdvisorService } from '#server/modules/advisors/index.js';
import type { ExternalPluginWorkerHost } from '#server/modules/plugins/index.js';
import type { SkillScope } from '#server/modules/skills/index.js';
import type { Store } from '#server/store.js';
import { AppError } from '#shared/errors.js';
import {
  ruleEvidenceSchema,
  type RuleReviewDraft,
  type RuleEvidence,
} from '#shared/memory/rule-review.js';
import { projectMemoryPluginId } from '#shared/run/memory.js';
import { approvedProjectMemoryDigest } from '../project-preview.js';
import { createPersonalMemoryService } from '../personal-store.js';
import { personalInstruction } from '#shared/memory/personal-catalog.js';
import { createRanking } from './rank.js';

const workerMatch = ruleEvidenceSchema
  .pick({ source: true, line: true, paths: true, excerpt: true })
  .extend({
    kind: z.enum(['project', 'scoped', 'skill', 'memory']),
    relation: z.enum(['duplicate', 'opposite', 'overlap', 'same-title']),
  });
const workerResult = z.strictObject({
  revision: z.string().regex(/^[a-f0-9]{64}$/u),
  partial: z.boolean(),
  sensitive: z.boolean(),
  matches: z.array(workerMatch).max(4),
});
type CatalogDeps = {
  pluginLifecycle: Parameters<typeof approvedProjectMemoryDigest>[0];
  externalPluginWorkerHost?: Pick<ExternalPluginWorkerHost, 'call'>;
  store: Pick<Store, 'get'> & { repos: Pick<Store['repos'], 'memoryLearning'> } & Parameters<
      typeof createPersonalMemoryService
    >[0];
  skills: Pick<SkillScope, 'context'>;
  inheritance: Pick<SkillInheritance, 'snapshot'>;
  agents: Pick<AgentProfiles, 'requireReady'>;
  advisors: Pick<AdvisorService, 'resolveForRun'>;
};
type Snapshot = ReturnType<SkillInheritance['snapshot']>;
type Ranking = ReturnType<typeof createRanking>;

function unavailable(): never {
  throw new AppError('RULE_REVIEW_UNAVAILABLE', '无法读取项目规则，请稍后重试。', 503);
}
function forbidden(): never {
  throw new AppError('RULE_REVIEW_FORBIDDEN', '当前项目或会话不可用。', 403);
}
function stale(): never {
  throw new AppError('RULE_REVIEW_STALE', '规则顾问的授权或范围已变化，请重新预览。', 409);
}

function skillPaths(paths: string | string[] | undefined) {
  return typeof paths === 'string' ? [paths] : (paths ?? []);
}

function projectScope(
  item: z.infer<typeof workerMatch>,
  snapshot: Snapshot | undefined,
  main: boolean,
): RuleEvidence['scope'] | undefined {
  const { kind, source, line, paths } = item;
  if (kind === 'memory') return line === 0 && !paths.length ? 'project' : undefined;
  if (!main || line < 1 || /[\p{Cc}\\:]/u.test(source)) return;
  if (kind === 'skill') {
    const slug = /^\.claude\/skills\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,63})\/SKILL\.md$/u.exec(
      source,
    )?.[1];
    if (!slug || !snapshot) return;
    for (const skill of snapshot.view.items) {
      if (skill.source !== 'workspace' || skill.effective === 'off') continue;
      const local = snapshot.local.get(skill.id);
      if (!local || local.singleFile || local.slug !== slug) continue;
      const expected = skillPaths(local.paths);
      if (paths.length !== expected.length || paths.some((path, i) => path !== expected[i])) return;
      const original = local.document.split(/\r?\n/u)[line - 1]?.trim();
      if (original !== item.excerpt) return;
      return paths.length ? 'conditional' : skill.effective === 'auto' ? 'automatic' : 'available';
    }
    return;
  }
  const rule =
    source.startsWith('.claude/rules/') &&
    source.endsWith('.md') &&
    source.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
  if (kind === 'scoped') return rule && paths.length ? 'conditional' : undefined;
  if (!paths.length && (rule || source === 'AGENTS.md' || source === 'CLAUDE.md')) return 'project';
}

function skillSummaries(snapshot: Snapshot, ranking: Ranking) {
  const { view, local } = snapshot;
  for (const item of view.items) {
    if (item.effective === 'off') continue;
    const skill = local.get(item.id);
    const paths = skillPaths(skill?.paths);
    const global = item.source === 'host' || item.library === 'global' || item.source === 'builtin';
    ranking.document(
      {
        kind: global ? 'globalSkill' : 'skill',
        source: item.source + ': ' + item.name,
        paths,
        scope: paths.length ? 'conditional' : item.effective === 'auto' ? 'automatic' : 'available',
      },
      item.description,
    );
  }
}

export function createRuleCatalog(deps: CatalogDeps) {
  const { store, pluginLifecycle, externalPluginWorkerHost: host } = deps;
  return async (projectId: string, input: RuleReviewDraft, signal: AbortSignal) => {
    signal.throwIfAborted();
    const approved = () => approvedProjectMemoryDigest(pluginLifecycle, projectId);
    const expectedDigest = approved();
    if (!expectedDigest) forbidden();
    if (!host) unavailable();
    const scope = () => {
      const project = store.get('projects', projectId);
      const session = input.sessionId ? store.get('sessions', input.sessionId) : undefined;
      if (
        !project.available ||
        (session &&
          (session.projectId !== projectId || session.status !== 'active' || session.creatingFork))
      )
        forbidden();
      return { project, session };
    };
    const initial = scope();
    if (expectedDigest !== approved()) stale();
    const { id, title, content } = input;
    let raw: unknown;
    try {
      raw = await host.call(
        projectMemoryPluginId,
        'memory.checkRule',
        { ...(id ? { id } : {}), title, content },
        { projectId, expectedDigest, signal, timeoutMs: 5000 },
      );
    } catch {
      signal.throwIfAborted();
      if (expectedDigest !== approved()) stale();
      unavailable();
    }
    signal.throwIfAborted();
    if (expectedDigest !== approved()) stale();
    const { project, session } = scope();
    if (project.path !== initial.project.path) stale();
    const result = workerResult.safeParse(raw);
    if (!result.success) unavailable();
    const worker = result.data;
    const ranking = createRanking(input);
    ranking.partial = !session || worker.partial || worker.matches.length === 4;
    ranking.sensitive ||= worker.sensitive;
    const hash = createHash('sha256');
    function version(...values: unknown[]) {
      hash.update(JSON.stringify(values));
    }
    version(
      projectId,
      project.path,
      expectedDigest,
      worker.revision,
      session?.id,
      session?.agentRevisionId,
      session?.draft.advisorId,
      session?.draft.mode,
      session?.draft.executionPreference,
      session?.draft.extensionSelections?.map(({ id, version }) => [id, version]),
      session?.memoryDisabled,
    );
    let snapshot: Snapshot | undefined;
    let workspace: string | undefined;
    try {
      const context = deps.skills.context(
        projectId,
        session,
        session ? session.draft.executionPreference === 'native-v1' : true,
      );
      workspace = context.projectPath;
      snapshot = deps.inheritance.snapshot(context, true);
      version(
        workspace,
        context.fallbackProjectPath,
        context.native,
        snapshot.view.enabled,
        snapshot.view.projectMode,
      );
      for (const item of snapshot.view.items) {
        version(
          item.id,
          item.source,
          item.library,
          item.version,
          item.mode,
          item.effective,
          item.override,
        );
      }
    } catch {
      ranking.partial = true;
    }
    const main = workspace === project.path;
    if (!main) ranking.partial = true;
    for (const item of worker.matches) {
      const scope = projectScope(item, snapshot, main);
      if (!scope) {
        ranking.partial = true;
        continue;
      }
      ranking.add({
        kind: item.kind,
        source: item.source,
        excerpt: item.excerpt,
        paths: item.paths,
        line: item.line,
        scope,
      });
    }

    if (session?.agentRevisionId) {
      try {
        const revision = deps.agents.requireReady(projectId, session.agentRevisionId);
        version(revision.id, revision.version);
        ranking.document(
          { kind: 'agent', source: revision.config.name, scope: 'selected', paths: [] },
          revision.config.instructions,
        );
      } catch {
        ranking.partial = true;
      }
    } else if (session?.draft.advisorId && workspace) {
      try {
        const selected = deps.advisors.resolveForRun({
          advisorId: session.draft.advisorId,
          workspaceFree: false,
          projectPath: workspace,
          requestedMode: session.draft.mode,
        });
        if (selected.memberSnapshots?.length !== selected.memberAdvisors?.length)
          ranking.partial = true;
        for (const advisor of [selected.advisor, ...(selected.memberAdvisors ?? [])]) {
          version(advisor.id, advisor.hash);
          const { mission, criticalRules, checklist } = advisor.sections;
          ranking.document(
            { kind: 'advisor', source: advisor.name, scope: 'selected', paths: [] },
            [advisor.summary, mission, ...criticalRules, ...checklist].join('\n'),
          );
        }
      } catch {
        ranking.partial = true;
      }
    }
    if (!session?.memoryDisabled) {
      try {
        const local = store.repos.memoryLearning.read(projectId);
        version(local?.version);
        for (const choice of local?.choices ?? []) {
          ranking.add({
            kind: 'memory',
            scope: 'project',
            source: input.locale === 'zh' ? '项目学习' : 'Project learning',
            line: 0,
            paths: [],
            excerpt: personalInstruction(choice, input.locale === 'en'),
          });
        }
        const personal = createPersonalMemoryService(store).read(projectId);
        version(
          personal.enabled,
          personal.projectRevision,
          personal.enabled ? personal.revision : null,
        );
        if (personal.enabled)
          for (const choice of personal.choices) {
            ranking.add({
              kind: 'personal',
              scope: 'default',
              source: input.locale === 'zh' ? '本机个人偏好' : 'Personal preferences',
              line: 0,
              paths: [],
              excerpt: personalInstruction(choice, input.locale === 'en'),
            });
          }
      } catch {
        ranking.partial = true;
      }
    }
    if (snapshot) skillSummaries(snapshot, ranking);
    signal.throwIfAborted();
    const evidence = ranking.selected();
    const { partial, sensitive } = ranking;
    version(evidence, partial, sensitive);
    return { evidence, partial, sensitive, fingerprint: hash.digest('hex') };
  };
}
