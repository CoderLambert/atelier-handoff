/**
 * @file 从当前有效的独立复验记录提炼可审核的手动 Skill。
 * @implementation 按验证流程聚合，先保护同名目录项，再核对阶段与故障症状，仅使用封闭词表生成双语草案。
 * @updated 2027-01-01T02:08:00+08:00
 */
import { createHash } from 'node:crypto';
import type { ExperienceView } from '#shared/memory/experience.js';
import type { SkillProposal, WorkflowSkill } from '#shared/memory/skill-evolution.js';

type Entry = ExperienceView['entries'][number];
type Locale = 'zh' | 'en';

const stages = {
  build: {
    zh: '构建',
    en: 'build',
    match:
      /构建(?!依赖图)|编译|打包|\b(?:build(?:s|ing)?(?! (?:a|an|the) )|compil(?:e|ation|ing)|bundl(?:e|ing))\b/u,
  },
  test: {
    zh: '测试',
    en: 'test run',
    match: /测试|单测|\b(?:tests?|testing|specs?|jest|vitest)\b/u,
  },
  check: {
    zh: '综合检查',
    en: 'validation check',
    match:
      /门禁|综合检查|质量检查|\b(?:(?:quality|ci|validation|run|npm|pnpm|yarn) checks?|quality gates?|validation)\b/u,
  },
  lint: {
    zh: '静态检查',
    en: 'lint check',
    match: /静态检查|代码规范|\b(?:es|ox)?lint(?:er|ing)?\b/u,
  },
  typecheck: {
    zh: '类型检查',
    en: 'type check',
    match: /类型检查|类型检测|\b(?:type ?check(?:ing)?|typescript|tsc)\b/u,
  },
};
const symptoms = {
  dependencies: {
    match:
      /缺包|(?:缺少|缺失|找不到|无法解析|未安装|没有安装|未找到).{0,8}(?:软件包|模块|依赖)|(?:软件包|依赖|模块).{0,8}(?:未安装|缺失|找不到|解析失败|不完整|未找到)|(?:恢复|重装|补齐).{0,6}依赖|\b(?:missing|unresolved|cannot find|cannot resolve|restore|reinstall|fix) (?:\w+ ){0,3}(?:packages?|modules?|dependencies)\b|\b(?:modules?|dependenc(?:y|ies)|packages?) (?:(?:(?:are|were|was|is) )?(?:missing|not (?:found|installed))|resolution (?:errors?|failures?))\b/u,
    zh: '找不到依赖包或无法解析模块',
    en: 'a missing package or unresolved module',
    zhAdvice: '先核对依赖清单和锁文件，再按现有安装流程恢复缺失的依赖。',
    enAdvice:
      'Compare the dependency manifest with the lockfile before restoring missing packages through the established installation process.',
  },
  types: {
    match:
      /类型.{0,8}(?:错误|不匹配|不兼容|不能赋值)|\bts\d{4,5}\b|\b(?:typescript|type) (?:errors?|mismatch(?:es)?|incompatibilit(?:y|ies))\b|\b(?:incompatible types|not assignable)\b/u,
    zh: '类型不兼容',
    en: 'a type mismatch',
    zhAdvice: '对照类型诊断和接口约定，修正不匹配的声明或调用。',
    enAdvice:
      'Compare the type diagnostic with the interface contract and correct the mismatched declaration or call.',
  },
  assertion: {
    match:
      /断言.{0,6}(?:失败|错误|不符)|(?:期望|预期).{0,12}(?:不符|不一致)|\b(?:failed|failing) (?:test )?assertions?\b|\b(?:assertion(?:error| failures?| errors?)|expected vs actual)\b/u,
    zh: '断言失败',
    en: 'a failed assertion',
    zhAdvice: '对照预期行为和实际结果，定位并修正偏差，保留有效断言。',
    enAdvice:
      'Compare expected and observed behavior, correct the discrepancy and retain the relevant assertions.',
  },
  lint: {
    match:
      /(?:静态检查|代码规范|规则).{0,6}(?:错误|违规|失败)|违反.{0,6}(?:规则|规范)|\b(?:es|ox)?lint(?:ing|er)? (?:rule )?(?:violations?|errors?|failures?)\b|\brule violations?\b/u,
    zh: '违反代码规范',
    en: 'a lint rule violation',
    zhAdvice: '核对报告中的规则和位置，按当前规范修正对应代码。',
    enAdvice:
      'Identify the reported rule and location and correct the code to comply with the active rule.',
  },
};

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().trim();
}
function relatedSkill(catalog: readonly WorkflowSkill[], entry: Entry) {
  let generic: WorkflowSkill | undefined;
  for (const skill of catalog) {
    if (!skill.available) continue;
    const text = normalize(skill.name + ' ' + skill.description).replace(/[-_/]+/gu, ' ');
    if (!stages[entry.check].match.test(text) || !symptoms[entry.cause].match.test(text)) continue;
    const managers = text.match(/\b(?:npm|pnpm|yarn)\b/gu);
    if (managers?.includes(entry.manager)) return skill;
    if (!managers) generic ??= skill;
  }
  return generic;
}

function targetFor(name: string, entry: Entry, catalog: readonly WorkflowSkill[]) {
  const exact = catalog.filter((item) => normalize(item.name) === name);
  const target =
    exact.find((item) => item.source !== 'generated' || !item.editable) ??
    exact[0] ??
    relatedSkill(catalog, entry);
  if (!target) return { kind: 'create' as const, target, before: '' };
  if (
    exact.length === 1 &&
    target.name === name &&
    target.source === 'generated' &&
    target.editable &&
    target.available &&
    target.body?.trim()
  ) {
    return { kind: 'update' as const, target, before: target.body };
  }
  return { kind: 'protected' as const, target, before: '' };
}

function wording(entry: Entry, locale: Locale, before: string) {
  const stage = stages[entry.check][locale];
  const issue = symptoms[entry.cause];
  const zh = locale === 'zh';
  const description = zh
    ? '排查' + stage + '时' + issue.zh + '的问题。'
    : 'Diagnose ' + issue.en + ' during a ' + stage + '.';
  // Add only missing sections. A new example or display language must not duplicate existing advice.
  const sections: [RegExp, string][] = [
    [
      /^\s*(?:触发|遇到|当.+时|trigger\b|when\b)/imu,
      zh
        ? '触发条件是' + stage + '时' + issue.zh + '。'
        : 'Trigger when a ' + stage + ' reports ' + issue.en + '.',
    ],
    [
      /^\s*(?:适用|适合|appl(?:ies|y|icability)\b|scope\b)/imu,
      zh
        ? '适用于以 ' + entry.manager + ' 管理依赖的工作目录。' + issue.zhAdvice
        : 'Applies to workspaces managed with ' + entry.manager + '. ' + issue.enAdvice,
    ],
    [
      /^\s*(?:验证|复验|verif(?:y|ication)\b|recheck\b)/imu,
      zh
        ? '验证时在相同环境中重复原来的' + stage + '，确认检查完整通过且原始症状消失。'
        : 'Verify by repeating the same ' +
          stage +
          ' in the same environment. Confirm that all checks passed and the original symptom is gone.',
    ],
    [
      /^\s*(?:风险|注意事项|risks?\b|caution\b)/imu,
      zh
        ? '风险在于环境或版本差异可能掩盖问题。若条件已变，先重新核实原因。'
        : 'Risk comes from changes in versions or environment that may mask the problem. Reassess the cause if conditions have changed.',
    ],
  ];
  const draft = [
    before,
    ...sections.filter(([pattern]) => !pattern.test(before)).map(([, line]) => line),
  ]
    .filter(Boolean)
    .join('\n');
  return { description, draft: draft.length <= 2000 ? draft : before };
}

function byId(a: { id: string }, b: { id: string }) {
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

function independentExamples(entries: ExperienceView['entries']) {
  const groups = new Map<string, Entry[]>();
  const ordered = entries
    .filter((e) => e.confirmed && e.status === 'current')
    .sort((a, b) => b.verifiedAt - a.verifiedAt || byId(a, b));
  for (const entry of ordered) {
    if ((entry.cause === 'dependencies') !== (entry.repair === 'install')) continue;
    const key = [entry.manager, entry.check, entry.cause, entry.repair].join(':');
    const group = groups.get(key) ?? [];
    if (
      group.length === 8 ||
      group.some(
        (e) => e.id === entry.id || e.runId === entry.runId || e.sessionId === entry.sessionId,
      )
    )
      continue;
    group.push(entry);
    groups.set(key, group);
  }
  return groups.values();
}

export function proposeWorkflows(
  entries: ExperienceView['entries'],
  catalog: readonly WorkflowSkill[],
  locale: Locale,
  include?: (proposal: SkillProposal) => boolean,
): SkillProposal[] {
  const proposals: SkillProposal[] = [];
  const ordered = catalog.toSorted(byId);
  for (const group of independentExamples(entries)) {
    const entry = group[0];
    if (!entry || group.length < 2) continue;
    const name = ['atelier', entry.manager, entry.check, entry.cause].join('-');
    const { kind, target, before } = targetFor(name, entry, ordered);
    const version = target?.version ?? 0;
    const proof = group.map((e) => [
      e.id,
      e.runId,
      e.sessionId,
      e.failureId,
      e.repairId,
      e.verificationId,
      e.verifiedAt,
    ]);
    const key = createHash('sha256')
      .update(
        JSON.stringify([name, entry.repair, proof, kind, target?.id, target?.source, version]),
      )
      .digest('hex');
    const proposal: SkillProposal = {
      key,
      kind,
      name: target?.name ?? name,
      source: target?.source ?? 'generated',
      version,
      before,
      runs: group.map((e) => e.runId),
      ...wording(entry, locale, before),
    };
    if (!include || include(proposal)) proposals.push(proposal);
    if (proposals.length === 8) break;
  }
  return proposals;
}
