/**
 * @file 从 EditorExtensionsSnapshot 提取已启用的自定义 LSP 动态语言规则，并幂等向 Monaco 注册未知语言 ID。
 * @implementation 零静态语言表耦合，确保自定义 stdio LSP 在前端启用后可立即为对应后缀/文件名挂载 Monaco 语言与 Provider。
 * @updated 2026-12-22T21:05:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import type { DynamicLspLanguageRule } from '@shared/lsp';

export function extractDynamicLspRulesFromSnapshot(
  snapshot?: EditorExtensionsSnapshot | null,
): DynamicLspLanguageRule[] {
  if (!snapshot || !Array.isArray(snapshot.items)) return [];
  const rules: DynamicLspLanguageRule[] = [];

  for (const item of snapshot.items) {
    if (!item.effectiveEnabled) continue;
    const manifest = item.manifest;
    if (manifest.kind !== 'lsp-server' || !manifest.custom || !manifest.launchSpec) continue;

    const extensions = manifest.launchSpec.extensions ?? [];
    const filenames = manifest.launchSpec.filenames ?? [];
    if (extensions.length === 0 && filenames.length === 0) continue;

    const primaryLanguageId = (manifest.languages[0] ?? manifest.id).trim().toLowerCase();
    if (!primaryLanguageId) continue;

    rules.push({
      languageId: primaryLanguageId,
      extensions,
      ...(filenames.length > 0 ? { filenames } : {}),
      ...(manifest.launchSpec.languageIdByExtension
        ? { languageIdByExtension: manifest.launchSpec.languageIdByExtension }
        : {}),
    });
  }

  return rules;
}

export function ensureDynamicMonacoLanguagesRegistered(
  monaco: typeof Monaco,
  rules: readonly DynamicLspLanguageRule[],
): void {
  if (rules.length === 0) return;
  if (
    typeof monaco.languages.getLanguages !== 'function' ||
    typeof monaco.languages.register !== 'function'
  ) {
    return;
  }

  const existing = new Set(monaco.languages.getLanguages().map((lang) => lang.id.toLowerCase()));

  for (const rule of rules) {
    const id = rule.languageId.trim().toLowerCase();
    if (id && !existing.has(id)) {
      monaco.languages.register({
        id,
        extensions: [...rule.extensions],
        ...(rule.filenames && rule.filenames.length > 0 ? { filenames: [...rule.filenames] } : {}),
      });
      existing.add(id);
    }

    if (rule.languageIdByExtension) {
      for (const mappedLang of Object.values(rule.languageIdByExtension)) {
        const subId = mappedLang.trim().toLowerCase();
        if (subId && !existing.has(subId)) {
          monaco.languages.register({ id: subId });
          existing.add(subId);
        }
      }
    }
  }
}
