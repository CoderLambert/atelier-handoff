/**
 * @file 选择本轮个人偏好并生成可复查的版本依据。
 * @implementation 先核对项目内确认项，再筛个人默认项，以明确任务与项目约定抑制相应维度，版本和顺序代替正文进入 Run。
 * @updated 2027-01-01T01:48:00+08:00
 */
import type { Run } from '#shared/types.js';
import {
  personalDimension,
  type PersonalMemory,
  type PersonalChoice,
} from '#shared/memory/personal.js';
import type { MemoryTrace } from '#shared/run/memory.js';
import { personalInstruction } from './personal-catalog.js';

type PersonalTrace = NonNullable<MemoryTrace['personal']>;
type SelectionInput = {
  read: () => PersonalMemory;
  run: Pick<Run, 'memoryDisabled' | 'purpose' | 'scheduleMeta' | 'channelRouteRevision'> & {
    sideChat?: Pick<NonNullable<Run['sideChat']>, 'mode'>;
  };
  task: string;
  project?: boolean;
  overrides?: PersonalChoice[];
  projectRules: () => string;
  projectMemory: string;
};

// Conservative vetoes only. No new preference or positive match is inferred from these phrases.
const explicitDirections: Record<ReturnType<typeof personalDimension>, RegExp> = {
  language:
    /(?:用|以|默认|使用|改成|换成|切换到|请|说|写|翻译成)\s*(?:简体|繁体)?(?:中文|英文|英语|汉语|日文|日语|法语|德语)|(?:中文|英文|英语|汉语|日文|日语|法语|德语)\s*(?:回复|回答|交流|书写|撰写|输出|说明|解释)|\b(?:reply|respond|answer|write|speak|output|communicate|explain|translate)\b.{0,32}\b(?:in|into|using)\s+\w+|\b(?:English|Chinese)\s+(?:only|by default)|\buse (?:English|Chinese)\b/iu,
  length:
    /简短|简洁|精简|详细|详尽|长文|一句话|字以内|展开说|\b(?:brief|briefly|concise|short|detailed|in detail|terse|verbose)\b/iu,
  conclusion:
    /结论|背景.{0,6}(?:在前|优先)|先.{0,6}(?:说明|解释|分析|背景|原因|过程)|\b(?:conclusion|reasoning first|start with|background first)\b/iu,
  plan: /先.{0,5}(?:方案|计划)|直接.{0,5}(?:实现|写|改)|(?:不|跳过).{0,6}(?:规划|方案|计划)|\b(?:plan first|skip planning|implement directly)\b/iu,
  research:
    /调研|先查|不.{0,6}(?:联网|检索|搜索|查资料)|\b(?:research|offline|without browsing|do not search)\b/iu,
  visuals: /图表|可视化|纯文本|只用文字|流程图|\b(?:diagrams?|visuals?|plain text|text only)\b/iu,
  noRepeat: /工作习惯|重述|重复解释|再说一遍|\b(?:habits?|repeat|restate)\b/iu,
};

export function selectPersonalMemory({
  read,
  run,
  task,
  projectRules,
  projectMemory,
  project,
  overrides: localOverrides,
}: SelectionInput) {
  if (
    run.memoryDisabled ||
    run.purpose ||
    run.scheduleMeta ||
    run.channelRouteRevision ||
    run.sideChat?.mode === 'discussion'
  )
    return;
  try {
    const { enabled, choices, revision } = read();
    if (!enabled || !choices.length) return;
    const rules = (projectRules() + '\n' + projectMemory).normalize('NFKC');
    const request = task.normalize('NFKC');
    const trace: PersonalTrace = { revision, entries: [] };
    const english =
      choices.includes('english') ||
      (!choices.includes('chinese') && /[a-z]/iu.test(request) && !/\p{Script=Han}/u.test(request));
    const lines: string[] = [];
    for (const choice of choices) {
      const text = personalInstruction(choice, english);
      const overrides = explicitDirections[personalDimension(choice)];
      const reason = overrides.test(request)
        ? 'exception'
        : localOverrides?.some((c) => personalDimension(c) === personalDimension(choice)) ||
            rules.includes(text) ||
            overrides.test(rules)
          ? 'covered'
          : 'default';
      trace.entries.push({ reason });
      if (reason === 'default') lines.push('- ' + text);
    }
    const body = lines.length
      ? [
          project ? '[Project Preferences]' : '[Personal Memory]',
          project
            ? english
              ? 'Confirmed project preferences only. Current requests and project rules take priority. No tool authorization.'
              : '仅为已确认的项目偏好，本轮要求和项目规则优先，不提供工具授权。'
            : english
              ? 'Personal defaults only. Current requests, project rules and permissions take priority. These preferences do not authorize tools.'
              : '以下是本机个人默认偏好，仅在不违反本轮任务、项目规则及权限时适用，不提供任何工具授权。',
          ...lines,
        ].join('\n')
      : '';
    return { trace, body };
  } catch {
    // Profile storage and diagnostics must not block ordinary conversation.
    return;
  }
}
