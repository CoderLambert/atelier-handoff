/**
 * @file 宿主可跨项目复用的通用行为。
 * @implementation 以固定文本生成输入，旧版项目选择只按完整的通用偏好匹配，不接受任意插值。
 * @updated 2027-01-01T01:20:00+08:00
 */
import { personalChoiceSchema, type PersonalChoice } from '#shared/memory/personal.js';

const texts: Record<PersonalChoice, readonly [string, string]> = {
  chinese: ['默认用中文回答。', 'Reply in Chinese by default.'],
  english: ['默认用英文回答。', 'Reply in English by default.'],
  concise: ['默认简洁回答。', 'Keep replies concise.'],
  detailed: ['默认详细回答。', 'Give detailed replies.'],
  conclusion: ['先给结论，再解释原因。', 'Start with the conclusion.'],
  plan: ['复杂功能先给方案，再写代码。', 'Plan complex features before writing code.'],
  research: [
    '开发新功能前优先调研成熟方案。',
    'Research established solutions before building new features.',
  ],
  visuals: [
    '涉及流程、架构和方案对比时优先用图表说明。',
    'Prefer visuals for processes, architecture and comparisons.',
  ],
  noRepeat: [
    '无需重复解释已经确认的工作习惯。',
    'Avoid repeating previously confirmed working preferences.',
  ],
};

export function personalInstruction(choice: PersonalChoice, english: boolean) {
  return texts[choice][english ? 1 : 0];
}

const known = new Map(
  personalChoiceSchema.options.flatMap((choice) =>
    texts[choice].map((text) => [text, choice] as const),
  ),
);
export function knownPreference(content: string) {
  return known.get(content.trim());
}
