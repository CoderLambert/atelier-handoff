/**
 * @file 从 EditorExtensionsSnapshot 提取已启用的自定义 LSP 动态语言规则，并幂等向 Monaco 注册未知语言 ID。
 * @implementation 零静态语言表耦合，并对空数组与同签名规则复用引用，避免 SSE 刷新触发编辑器 LSP 桥接抖动重连。
 * @updated 2026-12-23T07:36:00-08:00
 */
import type { PrunedMonaco } from './monaco/monaco-runtime';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import type { DynamicLspLanguageRule } from '@shared/lsp';

const EMPTY_DYNAMIC_LSP_RULES: readonly DynamicLspLanguageRule[] = Object.freeze([]);
let lastRulesSignature = '';
let lastRulesRef: readonly DynamicLspLanguageRule[] = EMPTY_DYNAMIC_LSP_RULES;

export function extractDynamicLspRulesFromSnapshot(
  snapshot?: EditorExtensionsSnapshot | null,
): readonly DynamicLspLanguageRule[] {
  if (!snapshot || !Array.isArray(snapshot.items) || snapshot.items.length === 0) {
    return EMPTY_DYNAMIC_LSP_RULES;
  }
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

  if (rules.length === 0) {
    return EMPTY_DYNAMIC_LSP_RULES;
  }

  const signature = JSON.stringify(rules);
  if (signature === lastRulesSignature) {
    return lastRulesRef;
  }
  lastRulesSignature = signature;
  lastRulesRef = Object.freeze(rules);
  return lastRulesRef;
}

export function ensureDynamicMonacoLanguagesRegistered(
  monaco: PrunedMonaco,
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
