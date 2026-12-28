/**
 * @file 计算并应用安装 Skill 与本机 Skill 的继承和运行选择。
 * @implementation 合并应用库、旧项目安装项和本机目录的可用性；校验手动选择及自动范围，并处理同名挂载冲突。
 * @updated 2026-12-27T19:00:00-08:00
 */
import {
  AppError,
  type Extension,
  type ExtensionSelection,
  type UsedExtension,
} from '#shared/types.js';
import type {
  SkillInheritanceItem,
  SkillInheritancePatch,
  SkillInheritanceView,
} from '#shared/extensions/skill-inheritance.js';
import {
  extensionSlash,
  inspectMarkdown,
  isGlobalSkill,
  type ExtensionBundle,
} from './extensions.js';
import {
  discoverBuiltinSkills,
  discoverHostSkills,
  discoverWorkspaceSkills,
  hasSkillShellInjection,
  type LocalSkill,
} from './local-catalog.js';
import { selectRunSkills, type RunSkill } from './run-skills.js';
import type { Store } from '#server/store.js';

export type SkillContext = {
  projectId?: string;
  projectPath?: string;
  fallbackProjectPath?: string;
  sessionId?: string;
  native: boolean;
  installed?: Extension[];
  boundAuto?: ReadonlySet<string>;
};

export class SkillInheritance {
  constructor(
    private readonly policy: Store['skillInheritance'],
    private readonly home?: string,
    private readonly builtinRoot?: string,
  ) {}

  snapshot(context: SkillContext, forRun = false) {
    const {
      projectId,
      projectPath,
      fallbackProjectPath,
      sessionId,
      native,
      installed = [],
      boundAuto,
    } = context;
    const enabled = this.policy.readGlobal();
    const projectMode = projectId ? this.policy.projectMode(projectId) : 'follow';
    const globalModes = this.policy.hostModes();
    const overrides = sessionId ? this.policy.sessionModes(sessionId) : undefined;
    const workspace =
      !boundAuto && projectPath ? discoverWorkspaceSkills(projectPath, fallbackProjectPath) : [];
    const host =
      !boundAuto && (!forRun || (native && enabled && projectMode === 'follow'))
        ? discoverHostSkills(this.home)
        : [];
    const overriddenSlugs = new Set([
      ...workspace.map(({ slug }) => slug),
      ...host.map(({ slug }) => slug),
    ]);
    const builtin = !boundAuto
      ? discoverBuiltinSkills(this.builtinRoot).filter(({ slug }) => !overriddenSlugs.has(slug))
      : [];
    const local = new Map([...workspace, ...host, ...builtin].map((skill) => [skill.id, skill]));
    const items: SkillInheritanceItem[] = [];
    for (const skill of installed) {
      if (skill.kind !== 'skill') continue;
      const meta = inspectMarkdown(skill.body, skill.package);
      const manual = skill.supported && skill.userInvocable;
      const auto = Boolean(
        !isGlobalSkill(skill) &&
        (!boundAuto || boundAuto.has(skill.id)) &&
        meta.supported &&
        meta.modelInvocable &&
        (skill.description || meta.description).trim() &&
        /^[a-z0-9][a-z0-9_-]{0,63}$/u.test(skill.name),
      );
      const mode = !skill.enabled
        ? 'off'
        : skill.autoInvoke !== false && auto
          ? 'auto'
          : manual
            ? 'manual'
            : 'off';
      items.push({
        id: skill.id,
        name: skill.name,
        description: skill.description || meta.description,
        ...(meta.argumentHint ? { argumentHint: meta.argumentHint } : {}),
        version: skill.version,
        source: 'atelier',
        library: isGlobalSkill(skill) ? 'global' : 'legacy',
        manual,
        auto,
        mode,
        ...effective(mode, overrides?.get(skill.id), mode === 'off' ? 'disabled' : undefined),
      });
    }
    for (const {
      id,
      source,
      name,
      description,
      argumentHint,
      version,
      auto,
      manual,
    } of workspace) {
      const mode: SkillInheritanceItem['mode'] = auto ? 'auto' : manual ? 'manual' : 'off';
      const unavailable = mode === 'off' ? 'disabled' : undefined;
      items.push({
        id,
        name,
        description,
        ...(argumentHint ? { argumentHint } : {}),
        version,
        source,
        mode,
        auto,
        manual,
        ...effective(
          mode,
          overrides?.get(id) === 'manual' && !manual ? 'off' : overrides?.get(id),
          unavailable,
        ),
      });
    }
    for (const { id, source, name, description, argumentHint, version, auto, manual } of host) {
      const mode = globalModes.get(id) ?? 'off';
      const unavailable = !enabled
        ? 'global-off'
        : projectMode === 'block'
          ? 'project-blocked'
          : !native && projectId
            ? 'not-native'
            : mode === 'off' || (mode === 'manual' && !manual) || (mode === 'auto' && !auto)
              ? 'disabled'
              : undefined;
      items.push({
        id,
        name,
        description,
        ...(argumentHint ? { argumentHint } : {}),
        version,
        source,
        mode,
        auto,
        manual,
        ...effective(
          mode,
          overrides?.get(id) === 'manual' && !manual ? 'off' : overrides?.get(id),
          unavailable,
        ),
      });
    }
    for (const { id, source, name, description, argumentHint, version, auto, manual } of builtin) {
      const defaultMode: SkillInheritanceItem['mode'] = auto ? 'auto' : manual ? 'manual' : 'off';
      const mode = globalModes.get(id) ?? defaultMode;
      const unavailable =
        mode === 'off' || (mode === 'manual' && !manual) || (mode === 'auto' && !auto)
          ? 'disabled'
          : undefined;
      items.push({
        id,
        name,
        description,
        ...(argumentHint ? { argumentHint } : {}),
        version,
        source,
        mode,
        auto,
        manual,
        ...effective(
          mode,
          overrides?.get(id) === 'manual' && !manual ? 'off' : overrides?.get(id),
          unavailable,
        ),
      });
    }
    const view: SkillInheritanceView = { enabled, projectMode, items };
    return { view, local };
  }

  update(context: SkillContext, patch: SkillInheritancePatch) {
    const invalid = () =>
      new AppError('EXTENSION_UNAVAILABLE', '该范围不允许使用或修改此 Skill。', 409);
    if (patch.type === 'global' && !context.projectId) this.policy.setGlobal(patch.enabled);
    else if (patch.type === 'project' && context.projectId && !context.sessionId)
      this.policy.setProjectMode(context.projectId, patch.mode);
    else if (patch.type === 'host' || patch.type === 'session') {
      const item = this.snapshot(context).view.items.find(({ id }) => id === patch.id);
      if (!item) throw invalid();
      if (
        patch.type === 'host' &&
        !context.projectId &&
        (item.source === 'host' || item.source === 'builtin')
      ) {
        if ((patch.mode === 'auto' && !item.auto) || (patch.mode === 'manual' && !item.manual))
          throw invalid();
        this.policy.setHostMode(item.id, patch.mode);
      } else if (patch.type === 'session' && context.sessionId) {
        if (patch.mode === 'manual' && (item.mode === 'off' || !item.manual)) throw invalid();
        this.policy.setSessionMode(context.sessionId, item.id, patch.mode);
      } else throw invalid();
    } else throw invalid();
    return this.snapshot(context).view;
  }
}

function effective(
  mode: SkillInheritanceItem['mode'],
  override: SkillInheritanceItem['override'] = 'follow',
  unavailable?: SkillInheritanceItem['reason'],
): Pick<SkillInheritanceItem, 'effective' | 'override' | 'reason'> {
  const reason = unavailable ?? (override === 'off' ? 'session-off' : undefined);
  return { effective: reason ? 'off' : override === 'manual' ? 'manual' : mode, override, reason };
}

type Snapshot = ReturnType<SkillInheritance['snapshot']>;

export function resolveSkillSelections(snapshot: Snapshot, selections: ExtensionSelection[]) {
  const project: ExtensionSelection[] = [];
  const local: LocalSkill[] = [];
  const seen = new Set<string>();
  for (const selection of selections) {
    const discovered = snapshot.local.get(selection.id);
    if (!discovered) {
      project.push(selection);
      continue;
    }
    if (seen.has(selection.id)) continue;
    seen.add(selection.id);
    const item = snapshot.view.items.find(({ id }) => id === selection.id);
    if (
      !item ||
      item.effective === 'off' ||
      !item.manual ||
      item.version !== selection.version ||
      selection.tools !== undefined
    )
      throw new AppError('EXTENSION_CHANGED', '所选 Skill 已停用或内容已更新，请重新选择。', 409);
    local.push(discovered);
  }
  return { project, local };
}

export function applySkillScope(
  snapshot: Snapshot,
  bundle: ExtensionBundle,
  installed: Extension[],
  local: LocalSkill[],
  requestText: string,
  allowedSkillIds?: ReadonlySet<string>,
  slashSelectionId?: string,
) {
  const items = new Map(snapshot.view.items.map((item) => [item.id, item]));
  const isAutomatic = (id: string) =>
    items.get(id)?.effective === 'auto' && (allowedSkillIds?.has(id) ?? true);
  for (const ref of bundle.used) {
    if (ref.kind !== 'skill') continue;
    const item = items.get(ref.id);
    if (!item || item.effective === 'off' || !item.manual || item.version !== ref.version)
      throw new AppError('EXTENSION_CHANGED', '所选 Skill 已停用，请重新选择。', 409);
  }
  const explicit = new Set(bundle.used.filter(({ kind }) => kind === 'skill').map(({ id }) => id));
  const globalPackageNames = new Set(
    installed.flatMap((item) =>
      item.kind === 'skill' && item.package && isGlobalSkill(item) && explicit.has(item.id)
        ? [item.name]
        : [],
    ),
  );
  // Exact global selection wins over an automatic legacy mount with the same SDK/package key.
  const skills = selectRunSkills(
    installed.filter(
      ({ id, name }) => explicit.has(id) || (isAutomatic(id) && !globalPackageNames.has(name)),
    ),
    bundle.used,
  );
  if (new Set(skills.map(({ name }) => name)).size !== skills.length)
    throw new AppError('EXTENSION_UNAVAILABLE', '本轮不能同时挂载同名 Skill。', 409);
  for (const skill of snapshot.local.values()) {
    if (!isAutomatic(skill.id) || local.some(({ id }) => id === skill.id)) continue;
    skills.push({
      ...localReference(skill),
      kind: 'skill',
      description: skill.description,
      text: skill.text,
      local: skill,
    } satisfies RunSkill);
  }
  const localInstructions = local.map((skill) => {
    const slash = extensionSlash(requestText);
    const args =
      slash && (slashSelectionId ? skill.id === slashSelectionId : slash.name === skill.name)
        ? slash.args
        : requestText;
    if (hasSkillShellInjection(skill.text)) {
      skills.push({
        ...localReference(skill),
        kind: 'skill',
        description: skill.description,
        text: skill.text,
        manual: true,
        local: skill,
      } satisfies RunSkill);
      const sdkName = `${skill.source}-skills:${skill.slug}`;
      return args
        ? `请先调用 Skill 工具执行 ${sdkName}（args: ${JSON.stringify(args)}），再结合其输出完成任务。`
        : `请先调用 Skill 工具执行 ${sdkName}，再结合其输出完成任务。`;
    }
    const label = `Skill ${skill.source}-skills:${skill.slug}`;
    const body = skill.text.replaceAll('${CLAUDE_SKILL_DIR}', () => skill.directory);
    const tokens = args ? args.split(/\s+/u) : [];
    const text = body.replace(
      /\$ARGUMENTS\[(\d+)\]|\$ARGUMENTS|\$(\d+)/gu,
      (match, bracketIndex: string | undefined, positionalIndex: string | undefined) => {
        if (match === '$ARGUMENTS') return args;
        return tokens[Number(bracketIndex ?? positionalIndex)] ?? '';
      },
    );
    return skill.singleFile
      ? `${label}：\n${text}`
      : `${label}（附属文件目录：${skill.directory}）：\n${text}`;
  });
  const used = [...bundle.used, ...local.map(localReference)];
  return { skills, used, prompt: [...localInstructions, bundle.prompt].join('\n\n') };
}

function localReference({ id, name, version, source }: LocalSkill): UsedExtension {
  return { id, kind: 'skill', name, version, source };
}
