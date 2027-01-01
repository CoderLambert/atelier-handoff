/**
 * @file 统一识别标准偏好与本轮要求或有效规则的冲突。
 * @implementation 仅抑制目录中已识别的偏好，不从请求中生成偏好，不读取存储。
 * @updated 2027-01-01T02:41:00+08:00
 */
import { personalDimension } from './personal.js';
import { knownPreference } from './personal-catalog.js';

// Conservative vetoes only. No new preference or positive match is inferred from these phrases.
export const explicitDirections: Record<ReturnType<typeof personalDimension>, RegExp> = {
  language:
    /(?:用|以|默认|使用|改成|换成|切换到|请|说|写|翻译成)\s*(?:简体|繁体)?(?:中文|英文|英语|汉语|日文|日语|法语|德语)|(?:中文|英文|英语|汉语|日文|日语|法语|德语)\s*(?:回复|回答|交流|书写|撰写|输出|说明|解释)|\b(?:reply|respond|answer|write|speak|output|communicate|explain|translate)\b.{0,32}\b(?:in|into|using)\s+(?:(?:simplified|traditional)\s+)?(?:English|Chinese|Mandarin|Japanese|French|German|Spanish|Korean|Russian|Italian|Portuguese|Dutch|Arabic|Hindi)\b|\b(?:English|Chinese)\s+(?:only|by default)|\buse (?:English|Chinese)\b/iu,
  length:
    /简短|简洁|精简|详细|详尽|长文|一句话|字以内|展开说|\b(?:brief|briefly|concise|short|detailed|in detail|terse|verbose)\b/iu,
  conclusion:
    /结论|背景.{0,6}(?:在前|优先)|先\s*(?:说明|解释|分析|(?:交代|说|讲|给出|介绍|讲讲|解释一下)?(?:背景|原因|过程))|\b(?:conclusion|reasoning first|start with|background first)\b/iu,
  plan: /先.{0,5}(?:方案|计划)|直接.{0,5}(?:实现|写|改)|(?:不|跳过).{0,6}(?:规划|方案|计划)|\b(?:plan first|skip planning|implement directly)\b/iu,
  research:
    /调研|先查|不.{0,6}(?:联网|检索|搜索|查资料)|\b(?:research|offline|without browsing|do not search)\b/iu,
  visuals: /图表|可视化|纯文本|只用文字|流程图|\b(?:diagrams?|visuals?|plain text|text only)\b/iu,
  noRepeat: /工作习惯|重述|重复解释|再说一遍|\b(?:habits?|repeat|restate)\b/iu,
};

/** Only recognize complete catalog entries. Free-form notes keep their own recall policy. */
export function projectPreferenceVeto(task: string, activeRules: ReadonlySet<string>) {
  const request = task.normalize('NFKC');
  const dimensions = new Set<ReturnType<typeof personalDimension>>();
  for (const line of activeRules) {
    const choice = knownPreference(line);
    if (choice) dimensions.add(personalDimension(choice));
  }
  return (content: string) => {
    const choice = knownPreference(content);
    if (!choice) return;
    const dimension = personalDimension(choice);
    if (explicitDirections[dimension].test(request)) return 'exception' as const;
    if (dimensions.has(dimension)) return 'covered' as const;
  };
}
