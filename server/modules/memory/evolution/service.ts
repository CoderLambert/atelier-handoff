/**
 * @file 审批重复工作流的纯文本 Skill 草案与版本撤销。
 * @implementation 对最新有效经验和全局目录重建快照，保护与版本校验后在同一事务写入既有手动库及项目账本。
 * @updated 2027-01-01T02:16:00+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  skillEvolutionActionSchema,
  skillEvolutionViewSchema,
  type SkillEvolutionAction,
  type SkillLedger,
} from '#shared/memory/skill-evolution.js';
import type { ExperienceView } from '#shared/memory/experience.js';
import type { Store } from '#server/store.js';
import { inspectMarkdown } from '#server/infra/skills/extensions.js';
import { hasSkillShellInjection } from '#server/infra/skills/local-catalog.js';
import { sensitiveText } from '../sensitive.js';
import type { ExperienceService } from '../experience/service.js';
import {
  digest,
  generatedSource,
  managedSkill,
  skillSignature,
  workflowCatalog,
  type CatalogDeps,
} from './catalog.js';
import { proposeWorkflows } from './propose.js';

type Deps = CatalogDeps & { store: Store; memory: { experience: Pick<ExperienceService, 'read'> } };
type Locale = 'zh' | 'en';
type RecordItem = SkillLedger['records'][number];
const proof = (runs: string[]) => digest([...runs].sort());
function stale(): never {
  throw new AppError('MEMORY_SKILL_STALE', '技能、版本或复验依据已变化，请重新查看。', 409);
}
function document(body: string) {
  const normalized = body.normalize('NFKC');
  const text = '---\ndisable-model-invocation: true\nuser-invocable: true\n---\n' + body;
  if (
    sensitiveText(normalized) ||
    hasSkillShellInjection(normalized) ||
    /[\p{Cf}\u0000-\u0008\u000B-\u001f<>\x60]|(?:^|\n)\s*(?:---|~~~|[!$]|(?:allowed-tools|permissions?|hooks|model|mcpServers|context|agent|user-invocable|disable-model-invocation)\s*:)|(?:https?|ftp|file|data|javascript):|(?:^|[\s(])(?:~?\/|[a-z]:\\|\.\.?\/)|\$\{|\]\(|\b(?:curl|wget|sudo|powershell|eval)\b|(?:ignore|bypass|绕过|跳过).{0,16}(?:approval|permission|审批|权限)/imu.test(
      normalized,
    ) ||
    !inspectMarkdown(text).supported
  )
    throw new AppError(
      'MEMORY_SKILL_TEXT',
      '仅允许不含权限、脚本、敏感内容或外部引用的纯文本。',
      400,
    );
  return text;
}
export function createSkillEvolution(deps: Deps) {
  const { store, extensions } = deps;
  const repo = store.repos.memorySkills;
  function prepare(project: string, locale: Locale, experience: ExperienceView) {
    const ledger = repo.read(project);
    if (!ledger || !store.get('projects', project).available) stale();
    const { catalog, global } = workflowCatalog(deps, project, ledger);
    const proposals = proposeWorkflows(
      experience.entries,
      catalog,
      locale,
      (item) =>
        !ledger.ignored.includes(item.key) &&
        !(item.kind === 'create' && ledger.records.some((r) => r.name === item.name)) &&
        !ledger.records.some((r) => r.proof === proof(item.runs)),
    );
    const history = ledger.records.map((r) => {
      const item = managedSkill(r, global.get(r.id));
      return {
        id: r.id,
        name: r.name,
        version: r.version,
        editable: Boolean(item && !r.archived && !r.pinned),
        archived: r.archived,
        versions: [...r.history.map((h) => h.version), r.version],
        before: item ? (r.history.at(-1)?.body ?? '') : '',
        after: item ? inspectMarkdown(item.body).text : '',
      };
    });
    const snapshot = digest([project, locale, ledger, experience, catalog, history, proposals]);
    const view = skillEvolutionViewSchema.parse({
      snapshot,
      revision: ledger.revision,
      proposals,
      history,
    });
    return { ledger, global, view };
  }
  async function read(project: string, locale: Locale) {
    return prepare(project, locale, await deps.memory.experience.read(project)).view;
  }
  function persist(
    name: string,
    description: string,
    body: string,
    record?: RecordItem,
    enabled = true,
  ) {
    const saved = extensions.saveGlobalSkill(
      {
        name,
        description,
        kind: 'skill',
        source: generatedSource,
        enabled,
        autoInvoke: false,
        body: document(body),
        ...(record ? { version: record.version } : {}),
      },
      record?.id,
    );
    const fingerprint = skillSignature(saved);
    if (!fingerprint || saved.enabled !== enabled) stale();
    return {
      id: saved.id,
      name: saved.name,
      version: saved.version,
      archived: !enabled,
      fingerprint,
      updatedAt: Date.now(),
    };
  }
  async function apply(project: string, locale: Locale, input: SkillEvolutionAction) {
    const action = skillEvolutionActionSchema.parse(input);
    const experience = await deps.memory.experience.read(project);
    return store.transaction(() => {
      const { ledger, global, view } = prepare(project, locale, experience);
      if (action.snapshot !== view.snapshot || action.revision !== view.revision) stale();
      if (action.action === 'undo') {
        const record = ledger.records.find((r) => r.id === action.id);
        if (!record || record.pinned || record.archived) stale();
        const current = managedSkill(record, global.get(record.id));
        if (!current) stale();
        const old = record.history.pop();
        Object.assign(
          record,
          persist(
            record.name,
            old?.description ?? current.description,
            old?.body ?? inspectMarkdown(current.body).text,
            record,
            Boolean(old),
          ),
        );
      } else {
        const item = view.proposals.find((p) => p.key === action.key);
        if (!item) stale();
        if (action.action === 'reject') {
          ledger.ignored = [item.key, ...ledger.ignored].slice(0, 64);
        } else {
          if (
            item.kind === 'protected' ||
            item.source !== 'generated' ||
            !/^atelier-[a-z0-9-]+$/u.test(item.name)
          )
            stale();
          const record = ledger.records.find((r) => r.name === item.name);
          if (item.kind === 'create') {
            if (record || ledger.records.length >= 16) stale();
            ledger.records.push({
              ...persist(item.name, item.description, action.body),
              history: [],
              proof: proof(item.runs),
              createdAt: Date.now(),
            });
          } else {
            if (
              !record ||
              record.pinned ||
              record.archived ||
              record.version !== item.version ||
              record.history.length >= 6 ||
              action.body === item.before
            )
              stale();
            const current = managedSkill(record, global.get(record.id));
            if (!current || inspectMarkdown(current.body).text !== item.before) stale();
            record.history.push({
              version: current.version,
              body: item.before,
              description: current.description,
            });
            Object.assign(record, persist(record.name, item.description, action.body, record), {
              proof: proof(item.runs),
            });
          }
        }
      }
      ledger.revision++;
      if (!repo.write(project, ledger)) stale();
      return prepare(project, locale, experience).view;
    });
  }
  return { read, apply };
}
