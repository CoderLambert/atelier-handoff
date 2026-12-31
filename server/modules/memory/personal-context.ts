/**
 * @file 选择本轮个人偏好并生成可复查的版本依据。
 * @implementation 标准项目偏好复用本轮例外判断，仅以完整目录行匹配项目规则。先核对项目内确认项，再筛个人默认项，以明确任务与项目约定抑制相应维度，版本和顺序代替正文进入 Run。
 * @updated 2027-01-01T02:41:00+08:00
 */
import type { Run } from '#shared/types.js';
import {
  personalDimension,
  type PersonalMemory,
  type PersonalChoice,
} from '#shared/memory/personal.js';
import type { MemoryTrace } from '#shared/run/memory.js';
import { explicitDirections } from '#shared/memory/preference-policy.js';
import { personalInstruction } from '#shared/memory/personal-catalog.js';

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
