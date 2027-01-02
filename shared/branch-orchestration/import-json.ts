/**
 * @file 提供并行分支编排工作台的 JSON 批量波次导入解析、校验与分支名分组工具。
 * @implementation 支持单波次对象、waves 包装对象及波次数组三种 JSON 格式；强制输出仅用于草稿创建的请求结构，并从分支名提取类型、分组前缀与任务编号以便后续追踪与合并。
 * @updated 2027-01-01T23:36:00-08:00
 */
import { z } from 'zod';
import { executorKindSchema } from './types.js';
import type { CreateBranchTaskInput, CreateWaveRequest } from './api.js';

const MAX_IMPORT_WAVES = 12;
const MAX_TASKS_PER_WAVE = 24;

export interface BranchNameGroupInfo {
  readonly branchName: string;
  readonly type: string | null;
  readonly group: string;
  readonly groupKey: string;
  readonly taskCode: string | null;
  readonly slug: string;
}

export interface BranchTaskGroupBucket<T extends { readonly branchName: string }> {
  readonly groupKey: string;
  readonly type: string | null;
  readonly group: string;
  readonly tasks: readonly T[];
}

export interface ParsedImportWave extends Omit<CreateWaveRequest, 'projectId'> {
  readonly groups: readonly string[];
}

export type BranchWaveJsonImportResult =
  | {
      readonly ok: true;
      readonly waves: readonly ParsedImportWave[];
      readonly warnings: readonly string[];
      readonly totalTasks: number;
    }
  | {
      readonly ok: false;
      readonly errors: readonly string[];
    };

export const DEFAULT_BRANCH_WAVE_DEV_STANDARDS: readonly string[] = [
  'Stage 0 并行资源复用：优先执行 ~/.local/bin/atelier-wave-bootstrap（或手动 df -h + git clone --reference-if-able + 核对 package-lock.json SHA-256 软链复用已含 .bin/tsx 与已编译 node-pty 的本机 node_modules），仅在哈希无匹配且可用磁盘 >=3GB 时才执行 npm ci；复用软链时必须显式 git add 业务路径，严禁 git add . 误提交软链。',
  '严格执行 TDD（test-driven-development）：先编写失败单测并确认红灯，再写最小实现至绿灯，最后重构；严禁先实现后补测或无测试提交。',
  '遵循 AGENTS.md 与 docs/agent-engineering-standards.md（mature-solution-first）：默认严格 TypeScript，禁止 any/as never/非空断言 !；严守路径别名与 0 循环依赖、400 行软护栏及 exclusivePaths/sharedAppendPaths 边界，禁止越界修改；新增或修改文件必须更新 @file/@implementation/@updated 维护头。',
  '凡涉及 UI/前端组件或交互改动，必须先读 DESIGN.md 并应用 UI 三层 Skill（product-ui-architecture / ui-selection-controls / ui-ux-interaction-audit），复用 @components/ui/* 原语与语义 Token（同步补齐中英文 i18n），并使用无头 Chrome（headless Chromium）完成明暗双主题真实 DOM 渲染与截图验收（Console 0 报错）。',
  '流水线重叠验证与独立审查：编码并 npx oxfmt --write 格式化后，并行执行受影响域单测与独立只读代码审查（agy review / independent-code-review），清零 Critical 与 Important 问题并复验通过后再提交。',
  '分层门禁（子分支轻校验 + 合入 main 走 GitHub CI 全量）：子分支开发期只跑受影响范围的格式、维护头（npm run check:headers -- --files）与针对改动范围的单元测试；推送时由 .githooks/pre-push 执行秒级变更文件轻校验（oxfmt --check + oxlint + check:headers，严禁 --no-verify），全量 npm run check 与 npm test 统一在 PR 合入 main 时由 GitHub CI（dependency-checks.yml）执行。',
];

export interface ParseBranchWaveImportOptions {
  readonly fallbackParentBranch?: string;
  readonly injectDefaultStandards?: boolean;
}

export function isValidBranchRefName(value: string): boolean {
  if (!value || value === 'HEAD' || value === '@' || value.startsWith('-')) return false;
  if (value.startsWith('/') || value.endsWith('/') || value.endsWith('.')) return false;
  if (value.includes('..') || value.includes('@{') || value.includes('//')) return false;

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return false;
    const ch = value[i];
    if (
      ch === '~' ||
      ch === '^' ||
      ch === ':' ||
      ch === '?' ||
      ch === '*' ||
      ch === '[' ||
      ch === '\\'
    ) {
      return false;
    }
  }

  for (const segment of value.split('/')) {
    if (!segment || segment.startsWith('.') || segment.endsWith('.lock')) return false;
  }

  return true;
}

const TASK_CODE_PREFIX_RE = /^((?:t\d+[a-z]?|issue-\d+|iss-\d+|pr-\d+))(?:[-_](.+))?$/i;
const GROUP_WITH_TASK_CODE_RE = /^([a-z0-9]+)-((?:t\d+[a-z]?|issue-\d+|iss-\d+))(?:[-_](.+))?$/i;

/**
 * 从分支名中提取分组键与任务代号：
 * - 3 段及以上：`fix/w1/t01-terminal-api` -> groupKey=`fix/w1`, taskCode=`T01`
 * - 2 段含分组+任务号：`fix/w1-t01-terminal-api` -> groupKey=`fix/w1`, taskCode=`T01`
 * - 2 段普通格式：`feat/auth-login` -> groupKey=`feat`, taskCode=null
 * - 无斜杠：`hotfix-login` -> groupKey=`ungrouped`, taskCode=null
 */
export function parseBranchNameGroup(branchName: string): BranchNameGroupInfo {
  const trimmed = branchName.trim();
  const segments = trimmed.split('/').filter((seg) => seg.length > 0);

  if (segments.length >= 3) {
    const type = segments[0] ?? null;
    const group = segments[1] ?? 'ungrouped';
    const tail = segments.slice(2).join('/');
    const codeMatch = TASK_CODE_PREFIX_RE.exec(tail);
    return {
      branchName: trimmed,
      type,
      group,
      groupKey: type ? `${type}/${group}` : group,
      taskCode: codeMatch?.[1] ? codeMatch[1].toUpperCase() : null,
      slug: codeMatch?.[2] ? codeMatch[2] : tail,
    };
  }

  if (segments.length === 2) {
    const type = segments[0] ?? null;
    const rest = segments[1] ?? '';
    const groupTaskMatch = GROUP_WITH_TASK_CODE_RE.exec(rest);
    if (groupTaskMatch?.[1] && groupTaskMatch[2]) {
      const group = groupTaskMatch[1];
      return {
        branchName: trimmed,
        type,
        group,
        groupKey: type ? `${type}/${group}` : group,
        taskCode: groupTaskMatch[2].toUpperCase(),
        slug: groupTaskMatch[3] ?? rest,
      };
    }

    const directCodeMatch = TASK_CODE_PREFIX_RE.exec(rest);
    return {
      branchName: trimmed,
      type,
      group: type ?? 'ungrouped',
      groupKey: type ?? 'ungrouped',
      taskCode: directCodeMatch?.[1] ? directCodeMatch[1].toUpperCase() : null,
      slug: directCodeMatch?.[2] ? directCodeMatch[2] : rest,
    };
  }

  return {
    branchName: trimmed,
    type: null,
    group: 'ungrouped',
    groupKey: 'ungrouped',
    taskCode: null,
    slug: trimmed,
  };
}

export function groupTasksByBranch<T extends { readonly branchName: string }>(
  tasks: readonly T[],
): readonly BranchTaskGroupBucket<T>[] {
  const order: string[] = [];
  const buckets = new Map<string, { type: string | null; group: string; tasks: T[] }>();

  for (const task of tasks) {
    const info = parseBranchNameGroup(task.branchName);
    const existing = buckets.get(info.groupKey);
    if (existing) {
      existing.tasks.push(task);
    } else {
      order.push(info.groupKey);
      buckets.set(info.groupKey, {
        type: info.type,
        group: info.group,
        tasks: [task],
      });
    }
  }

  return order.map((groupKey) => {
    const bucket = buckets.get(groupKey);
    return {
      groupKey,
      type: bucket?.type ?? null,
      group: bucket?.group ?? groupKey,
      tasks: bucket?.tasks ?? [],
    };
  });
}

const rawImportTaskSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  ticketId: z.string().trim().min(1).max(120).nullable().optional(),
  title: z.string().trim().min(1).max(240),
  branchName: z.string().trim().min(1).max(255),
  executor: executorKindSchema.optional().default('cloud-web'),
  exclusivePaths: z.array(z.string().trim().min(1)).optional().default([]),
  sharedAppendPaths: z.array(z.string().trim().min(1)).optional().default([]),
  verificationCommands: z.array(z.string().trim().min(1)).optional().default([]),
  promptText: z.string().max(32_000).optional().default(''),
  dependsOnTaskIds: z.array(z.string().trim().min(1)).optional().default([]),
});

const devStandardsSchema = z.array(z.string().trim().min(1).max(500)).max(24).optional();

const rawImportWaveSchema = z.object({
  title: z.string().trim().min(1).max(240),
  parentBranch: z.string().trim().min(1).max(255).optional(),
  designDocPath: z.string().trim().min(1).max(1_024).nullable().optional(),
  devStandards: devStandardsSchema,
  tasks: z.array(rawImportTaskSchema).min(1).max(MAX_TASKS_PER_WAVE),
});

const rawImportEnvelopeSchema = z.object({
  defaultParentBranch: z.string().trim().min(1).max(255).optional(),
  parentBranch: z.string().trim().min(1).max(255).optional(),
  designDocPath: z.string().trim().min(1).max(1_024).nullable().optional(),
  devStandards: devStandardsSchema,
  waves: z.array(rawImportWaveSchema).min(1).max(MAX_IMPORT_WAVES),
});

function mergeTaskPromptWithStandards(promptText: string, standards: readonly string[]): string {
  if (standards.length === 0) return promptText;
  const block = [
    '【强制开发与验收规范】',
    ...standards.map((rule, idx) => `${idx + 1}. ${rule}`),
  ].join('\n');
  const trimmed = promptText.trim();
  if (!trimmed) return block.slice(0, 32_000);
  if (trimmed.includes('【强制开发与验收规范】')) return trimmed;
  return `${trimmed}\n\n${block}`.slice(0, 32_000);
}

const rawImportArraySchema = z.array(rawImportWaveSchema).min(1).max(MAX_IMPORT_WAVES);

function formatZodIssues(issues: readonly z.ZodIssue[]): string[] {
  return issues.slice(0, 8).map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : 'root';
    return `${path}: ${issue.message}`;
  });
}

export function parseBranchWaveImportJson(
  rawText: string,
  options: ParseBranchWaveImportOptions = {},
): BranchWaveJsonImportResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, errors: ['JSON 内容不能为空。'] };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(trimmed);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, errors: [`JSON 语法解析失败：${msg}`] };
  }

  let rawWaves: z.infer<typeof rawImportWaveSchema>[];
  let envelopeParentBranch: string | undefined;
  let envelopeDesignDocPath: string | null | undefined;
  let envelopeDevStandards: readonly string[] = [];

  if (Array.isArray(parsedJson)) {
    const arrRes = rawImportArraySchema.safeParse(parsedJson);
    if (!arrRes.success) {
      return { ok: false, errors: formatZodIssues(arrRes.error.issues) };
    }
    rawWaves = arrRes.data;
  } else if (typeof parsedJson === 'object' && parsedJson !== null && 'waves' in parsedJson) {
    const envRes = rawImportEnvelopeSchema.safeParse(parsedJson);
    if (!envRes.success) {
      return { ok: false, errors: formatZodIssues(envRes.error.issues) };
    }
    rawWaves = envRes.data.waves;
    envelopeParentBranch = envRes.data.defaultParentBranch ?? envRes.data.parentBranch;
    envelopeDesignDocPath = envRes.data.designDocPath;
    envelopeDevStandards = envRes.data.devStandards ?? [];
  } else {
    const singleRes = rawImportWaveSchema.safeParse(parsedJson);
    if (!singleRes.success) {
      return { ok: false, errors: formatZodIssues(singleRes.error.issues) };
    }
    rawWaves = [singleRes.data];
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  const seenGlobalBranches = new Map<string, string>();
  const normalizedWaves: ParsedImportWave[] = [];
  let totalTasks = 0;

  for (let waveIdx = 0; waveIdx < rawWaves.length; waveIdx += 1) {
    const wave = rawWaves[waveIdx];
    if (!wave) continue;

    const parentBranch = (
      wave.parentBranch ??
      envelopeParentBranch ??
      options.fallbackParentBranch ??
      ''
    ).trim();

    if (!parentBranch) {
      errors.push(`第 ${waveIdx + 1} 个波次「${wave.title}」缺少 parentBranch。`);
      continue;
    }
    if (!isValidBranchRefName(parentBranch)) {
      errors.push(`第 ${waveIdx + 1} 个波次「${wave.title}」的 parentBranch 无效：${parentBranch}`);
    }

    const waveBranchSet = new Set<string>();
    const waveTaskIdSet = new Set<string>();
    const groupSet = new Set<string>();
    const tasks: CreateBranchTaskInput[] = [];

    for (let taskIdx = 0; taskIdx < wave.tasks.length; taskIdx += 1) {
      const rawTask = wave.tasks[taskIdx];
      if (!rawTask) continue;

      if (!isValidBranchRefName(rawTask.branchName)) {
        errors.push(
          `波次「${wave.title}」第 ${taskIdx + 1} 个任务的分支名无效：${rawTask.branchName}`,
        );
      }

      if (waveBranchSet.has(rawTask.branchName)) {
        errors.push(`波次「${wave.title}」存在重复分支名：${rawTask.branchName}`);
      } else {
        waveBranchSet.add(rawTask.branchName);
      }

      const prevWaveTitle = seenGlobalBranches.get(rawTask.branchName);
      if (prevWaveTitle && prevWaveTitle !== wave.title) {
        warnings.push(
          `分支 ${rawTask.branchName} 同时出现在「${prevWaveTitle}」和「${wave.title}」中。`,
        );
      } else {
        seenGlobalBranches.set(rawTask.branchName, wave.title);
      }

      if (rawTask.id) {
        if (waveTaskIdSet.has(rawTask.id)) {
          errors.push(`波次「${wave.title}」存在重复任务 ID：${rawTask.id}`);
        } else {
          waveTaskIdSet.add(rawTask.id);
        }
      }

      const groupInfo = parseBranchNameGroup(rawTask.branchName);
      groupSet.add(groupInfo.groupKey);
      const baseStandards =
        options.injectDefaultStandards &&
        envelopeDevStandards.length === 0 &&
        (wave.devStandards?.length ?? 0) === 0
          ? DEFAULT_BRANCH_WAVE_DEV_STANDARDS
          : [];
      const mergedStandards = [
        ...baseStandards,
        ...envelopeDevStandards.filter((item) => !baseStandards.includes(item)),
        ...(wave.devStandards ?? []).filter(
          (item) => !baseStandards.includes(item) && !envelopeDevStandards.includes(item),
        ),
      ];

      tasks.push({
        ...(rawTask.id ? { id: rawTask.id } : {}),
        ...(rawTask.ticketId !== undefined ? { ticketId: rawTask.ticketId } : {}),
        title: rawTask.title,
        branchName: rawTask.branchName,
        executor: rawTask.executor,
        exclusivePaths: rawTask.exclusivePaths,
        sharedAppendPaths: rawTask.sharedAppendPaths,
        verificationCommands: rawTask.verificationCommands,
        promptText: mergeTaskPromptWithStandards(rawTask.promptText, mergedStandards),
        dependsOnTaskIds: rawTask.dependsOnTaskIds,
      });
    }

    for (const task of tasks) {
      for (const depId of task.dependsOnTaskIds) {
        if (!waveTaskIdSet.has(depId)) {
          errors.push(`波次「${wave.title}」任务「${task.title}」依赖了未定义的任务 ID：${depId}`);
        }
      }
    }

    totalTasks += tasks.length;
    normalizedWaves.push({
      title: wave.title,
      parentBranch,
      designDocPath:
        wave.designDocPath !== undefined ? wave.designDocPath : (envelopeDesignDocPath ?? null),
      tasks,
      groups: [...groupSet],
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    waves: normalizedWaves,
    warnings,
    totalTasks,
  };
}

export function buildBranchWaveImportTemplate(defaultParentBranch = 'main'): string {
  const sample = {
    defaultParentBranch,
    designDocPath: 'docs/plans/example-plan.md',
    devStandards: [...DEFAULT_BRANCH_WAVE_DEV_STANDARDS],
    waves: [
      {
        title: 'Wave 1: 核心止血与边界加固',
        tasks: [
          {
            id: 't01',
            title: 'T01: 修复前端请求序列化边界',
            branchName: 'fix/w1/t01-client-serialize',
            executor: 'cloud-web',
            exclusivePaths: ['frontend/src/use-query/example/**'],
            sharedAppendPaths: [],
            verificationCommands: ['npm run check'],
            promptText: '修复序列化双重编码问题并补充单元测试，验证通过后推送分支。',
          },
          {
            id: 't02',
            title: 'T02: 补齐服务端鉴权门禁',
            branchName: 'fix/w1/t02-server-auth-guard',
            executor: 'cloud-web',
            exclusivePaths: ['server/modules/example/**'],
            sharedAppendPaths: [],
            verificationCommands: ['npm run check'],
            promptText: '在路由前置校验鉴权状态并补充单测，验证通过后推送分支。',
          },
        ],
      },
    ],
  };
  return JSON.stringify(sample, null, 2);
}

export function buildAiTaskSplitPrompt(
  defaultParentBranch = 'main',
  designDocPath = 'docs/superpowers/plans/<plan-file>.md',
): string {
  return [
    '请根据架构设计文档/实施计划，为 atelier-handoff 的「并行分支编排工作台」生成可直接批量导入的 JSON（只输出合法 JSON，不要附加解释）。',
    '',
    `默认父分支（defaultParentBranch）：${defaultParentBranch}`,
    `设计文档路径（designDocPath）：${designDocPath}`,
    '拆分与防偏移规范（参见 docs/branch-wave-task-splitting-guide.md 与 AGENTS.md）：',
    '1. 使用 { "defaultParentBranch", "designDocPath", "devStandards", "waves": [...] } 顶层结构，每个波次 2–5 个并行任务。',
    '2. 同波次无依赖任务的 exclusivePaths 必须完全正交零重叠；i18n/barrel/路由注册等追加型文件写入 sharedAppendPaths。',
    '3. 分支名统一使用 3 段分组格式 <type>/<group>/<taskCode>-<slug>（如 fix/arch-w1/t01-xxx），方便按组追踪 Issue 与合并。',
    '4. devStandards 必须包含：Stage 0 并行资源复用（优先 atelier-wave-bootstrap / 按 package-lock.json SHA-256 软链复用 node_modules，禁盲跑 npm ci 与 git add .）、严格 TDD、成熟方案优先与架构防膨胀边界（零 any/!、路径别名、0 循环依赖、400 行护栏、维护头、严禁越界）、UI 三层 Skill + 无头 Chrome 明暗双主题截图验收、测试与独立只读审查（agy review / independent-code-review）并行重叠、以及分层门禁（子分支仅针对改动范围跑单测与维护头，.githooks/pre-push 执行秒级变更文件轻校验，全量 npm run check 与 npm test 统一在 PR 合入 main 时由 GitHub CI 执行）。',
    '5. 不要输出自动启动字段，导入后强制保持草稿状态，由人工核对后手动启动。',
  ].join('\n');
}
