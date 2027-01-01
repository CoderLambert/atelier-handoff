/**
 * @file 定义纯文本草稿的行内引用契约。
 * @implementation 校验行内引用，提取显式角色与斜杠命令的选择快照，区分同名文件。
 * @updated 2027-01-01T00:49:23+08:00
 */
import { z } from 'zod';
import { composerTextLimit } from './message-quotes.js';
import { agentMentions } from '../subagents/mentions.js';
import { subagentBindingsSchema, type SubagentBindings } from '../subagents/schema.js';
import type { ExtensionSelection } from '../extensions/extensions.js';

const offset = z.number().int().min(0).max(composerTextLimit);
export const composerReferencesSchema = z
  .array(
    z
      .strictObject({
        kind: z.enum(['skill', 'command', 'file', 'quote', 'agent']),
        binding: subagentBindingsSchema.element.optional(),
        text: z
          .string()
          .min(1)
          .max(composerTextLimit)
          .regex(/^[^\r]+$/u),
        start: offset,
        end: offset,
        id: z.string().min(1).max(200).optional(),
        version: z.number().int().positive().optional(),
      })
      .refine(({ kind, text, binding }) =>
        kind === 'agent'
          ? binding !== undefined && text === `@agent-${binding.slug}`
          : binding === undefined && (kind === 'quote' || !text.includes('\n')),
      ),
  )
  .max(128);
export type ComposerReference = z.infer<typeof composerReferencesSchema>[number];

export function matchComposerReferences(
  text: string,
  references?: readonly ComposerReference[],
): ComposerReference[] | undefined {
  if (!references?.length) return;
  let end = 0;
  const valid = references.filter((reference) => {
    if (
      reference.start < end ||
      reference.end <= reference.start ||
      text.slice(reference.start, reference.end) !== reference.text
    )
      return false;
    end = reference.end;
    return true;
  });
  return valid.length ? valid : undefined;
}

/** 模板展开或润色替换全文时，只迁移仍明确点名的旧选择，绝不从新目录补全身份。 */
export function rebasePickedRoles(text: string, references?: readonly ComposerReference[]) {
  const picks = references?.filter(({ kind }) => kind === 'agent');
  if (!picks?.length) return;
  const result: ComposerReference[] = [];
  for (const { slug, start, end } of agentMentions(text)) {
    const index = picks.findIndex(({ binding }) => binding?.slug === slug);
    if (index < 0) continue;
    const [ref] = picks.splice(index, 1);
    if (ref) result.push({ ...ref, start, end });
    if (!picks.length) break;
  }
  return result.length ? result : undefined;
}

export function fileMention(path: string) {
  const token = `@${path}`;
  return agentMentions(token)[0]?.start === 0 ? `@./${path}` : token;
}

/** Only active tokens constrain dispatch; old file references may still contain bare @agent- names. */
export function resolveComposerMentions(text: string, references?: readonly ComposerReference[]) {
  if (!references?.length || !text.includes('@agent-')) return { text };
  const valid = matchComposerReferences(text, references);
  if (!valid) return { text };
  const selections: SubagentBindings = [];
  // Mirror the message input's trim without losing the original reference offsets.
  const trimmed = text.trim();
  const shift = text.length - text.trimStart().length;
  const mentions = new Map(agentMentions(trimmed).map((m) => [m.start + shift, m]));
  let output = '';
  let offset = 0;
  for (const ref of valid) {
    const mention = mentions.get(ref.start);
    if (!mention) continue;
    if (ref.kind === 'file') {
      output += text.slice(offset, ref.start) + fileMention(ref.text.slice(1));
      offset = ref.end;
    } else if (ref.kind === 'agent' && ref.binding && mention.end + shift === ref.end) {
      selections.push(ref.binding);
    }
  }
  return {
    text: output + text.slice(offset),
    ...(selections.length && { subagentSelections: selections }),
  };
}

export function leadingSlashSelection(
  text: string,
  references?: readonly ComposerReference[],
): ExtensionSelection | undefined {
  const leading = text.length - text.trimStart().length;
  const reference = references?.find(
    ({ kind, start }) => (kind === 'skill' || kind === 'command') && start === leading,
  );
  if (
    !reference?.id ||
    !reference.version ||
    !/^\/[\p{L}\p{N}_:-]+$/u.test(reference.text) ||
    text.slice(reference.start, reference.end) !== reference.text ||
    (reference.end < text.length && !/\s/u.test(text.charAt(reference.end)))
  )
    return;
  return { id: reference.id, version: reference.version };
}
