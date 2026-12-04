/**
 * @file 定义纯文本草稿的行内引用契约。
 * @implementation 校验引用类型和正文范围，并从正文开头的有效 Skill 或命令引用提取固定版本选择。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { z } from 'zod';
import { composerTextLimit } from './message-quotes.js';
import type { ExtensionSelection } from '../extensions/extensions.js';

const offset = z.number().int().min(0).max(composerTextLimit);
export const composerReferencesSchema = z
  .array(
    z
      .strictObject({
        kind: z.enum(['skill', 'command', 'file', 'quote']),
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
      .refine(({ kind, text }) => kind === 'quote' || !text.includes('\n')),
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
