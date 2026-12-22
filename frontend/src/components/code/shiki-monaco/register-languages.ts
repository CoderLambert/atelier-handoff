/**
 * @file 在 Monaco 初始化阶段同步注册小众语言扩展点与基础编辑配置。
 * @implementation 基于 shared/lsp/language-descriptors.ts 注册 Monaco 0.58 未内置的小众语言 id/extensions/filenames 及 comments/brackets/autoClosingPairs，确保模型创建瞬间即获得正确 languageId 与注释/括号配对。
 * @updated 2026-12-22T04:22:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import { LANGUAGE_DESCRIPTORS, type LanguageDescriptor } from '@shared/lsp/language-descriptors';

const registeredMonacoInstances = new WeakSet<object>();

function buildLanguageConfiguration(
  descriptor: LanguageDescriptor,
): Monaco.languages.LanguageConfiguration {
  const brackets: Monaco.languages.CharacterPair[] = (descriptor.brackets ?? []).map(
    ([open, close]) => [open, close],
  );
  const autoClosingPairs: Monaco.languages.IAutoClosingPairConditional[] = [
    ...brackets.map(([open, close]) => ({ open, close })),
    { open: '"', close: '"', notIn: ['string'] },
    { open: "'", close: "'", notIn: ['string', 'comment'] },
  ];
  const surroundingPairs: Monaco.languages.IAutoClosingPair[] = [
    ...brackets.map(([open, close]) => ({ open, close })),
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ];

  const comments: Monaco.languages.CommentRule | undefined = descriptor.comments
    ? {
        ...(descriptor.comments.lineComment
          ? { lineComment: descriptor.comments.lineComment }
          : {}),
        ...(descriptor.comments.blockComment
          ? {
              blockComment: [
                descriptor.comments.blockComment[0],
                descriptor.comments.blockComment[1],
              ] as Monaco.languages.CharacterPair,
            }
          : {}),
      }
    : undefined;

  return {
    ...(comments ? { comments } : {}),
    ...(brackets.length > 0 ? { brackets } : {}),
    autoClosingPairs,
    surroundingPairs,
  };
}

export function registerNicheMonacoLanguages(monaco: typeof Monaco): void {
  if (registeredMonacoInstances.has(monaco)) return;
  registeredMonacoInstances.add(monaco);

  const existingIds = new Set(monaco.languages.getLanguages().map((lang) => lang.id));
  const seen = new Set<string>();

  for (const descriptor of LANGUAGE_DESCRIPTORS) {
    const id = descriptor.monacoLanguageId;
    if (seen.has(id) || existingIds.has(id)) continue;
    if (!descriptor.shikiFallback && !descriptor.filenames?.length) continue;
    seen.add(id);

    monaco.languages.register({
      id,
      extensions: [...descriptor.extensions],
      ...(descriptor.filenames?.length ? { filenames: [...descriptor.filenames] } : {}),
      ...(descriptor.aliases?.length ? { aliases: [...descriptor.aliases] } : {}),
    });

    if (descriptor.comments || descriptor.brackets?.length) {
      monaco.languages.setLanguageConfiguration(id, buildLanguageConfiguration(descriptor));
    }
  }
}
