/**
 * @file 代码片段声明式自动导入（Auto-Import）统一入口。
 * @implementation 按语言路由至 TS/JS/Vue 与 Python 轻量导入分析合并引擎，并提供选区反向提取导入与导入预览格式化能力。
 * @updated 2026-12-30T05:32:00-08:00
 */
import { MAX_SNIPPET_IMPORTS, type SnippetImportSpec } from '@shared/editor-extensions';
import {
  formatImportSpecPreview,
  splitLines,
  type AutoImportMissingSummary,
  type AutoImportPlan,
  type AutoImportTextEdit,
} from './auto-import-shared';
import {
  findVueScriptBlock,
  parseJsImports,
  planJsAutoImports,
  planVueAutoImports,
} from './auto-import-js';
import { parsePythonImports, planPythonAutoImports } from './auto-import-python';

export {
  formatImportSpecPreview,
  type AutoImportMissingSummary,
  type AutoImportPlan,
  type AutoImportTextEdit,
};

type LanguageFamily = 'js' | 'vue' | 'python' | 'unsupported';

const JS_LANGUAGES = new Set([
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
  'ts',
  'tsx',
  'js',
  'jsx',
]);

function detectLanguageFamily(languageId: string): LanguageFamily {
  const norm = languageId.trim().toLowerCase();
  if (JS_LANGUAGES.has(norm)) return 'js';
  if (norm === 'vue') return 'vue';
  if (norm === 'python' || norm === 'py') return 'python';
  return 'unsupported';
}

export function planSnippetAutoImports(
  sourceText: string,
  languageId: string,
  specs: readonly SnippetImportSpec[] | undefined,
): AutoImportPlan {
  if (!specs || specs.length === 0) return { edits: [], missing: [] };
  const family = detectLanguageFamily(languageId);
  if (family === 'js') return planJsAutoImports(sourceText, specs);
  if (family === 'vue') return planVueAutoImports(sourceText, specs);
  if (family === 'python') return planPythonAutoImports(sourceText, specs);
  return { edits: [], missing: [] };
}

function collectReferencedIdentifiers(selectionText: string): Set<string> {
  const tokens = new Set<string>();
  const regex = /\b[A-Za-z_$][A-Za-z0-9_$]*\b/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(selectionText)) !== null) {
    tokens.add(match[0]);
  }
  return tokens;
}

export function extractImportsForSelection(
  sourceText: string,
  selectionText: string,
  languageId: string,
): SnippetImportSpec[] {
  if (!sourceText.trim() || !selectionText.trim()) return [];
  const family = detectLanguageFamily(languageId);
  if (family === 'unsupported') return [];

  const refs = collectReferencedIdentifiers(selectionText);
  if (refs.size === 0) return [];

  const results: SnippetImportSpec[] = [];

  if (family === 'js' || family === 'vue') {
    const scriptText =
      family === 'vue' ? (findVueScriptBlock(sourceText)?.content ?? '') : sourceText;
    if (!scriptText) return [];
    const parsed = parseJsImports(splitLines(scriptText));
    for (const imp of parsed) {
      if (results.length >= MAX_SNIPPET_IMPORTS) break;
      if (imp.isSideEffect) continue;

      const matchedDefault =
        imp.defaultName && refs.has(imp.defaultName) ? imp.defaultName : undefined;
      const matchedNs =
        imp.namespaceName && refs.has(imp.namespaceName) ? imp.namespaceName : undefined;
      const matchedNamed = imp.named.filter((n) => refs.has(n.local)).map((n) => n.raw);

      if (!matchedDefault && !matchedNs && matchedNamed.length === 0) continue;

      const spec: SnippetImportSpec = {
        module: imp.module,
        ...(matchedDefault ? { default: matchedDefault } : {}),
        ...(matchedNs ? { namespace: matchedNs } : {}),
        ...(matchedNamed.length > 0 ? { named: matchedNamed } : {}),
        ...(imp.isTypeOnly ? { isTypeOnly: true } : {}),
      };
      results.push(spec);
    }
    return results;
  }

  if (family === 'python') {
    const parsed = parsePythonImports(splitLines(sourceText));
    for (const imp of parsed) {
      if (results.length >= MAX_SNIPPET_IMPORTS) break;
      if (imp.isFuture) continue;
      if (imp.kind === 'from') {
        const matched = imp.items.filter((it) => refs.has(it.local)).map((it) => it.raw);
        if (matched.length > 0) {
          results.push({ module: imp.module, named: matched });
        }
      } else {
        for (const it of imp.items) {
          if (results.length >= MAX_SNIPPET_IMPORTS) break;
          if (!refs.has(it.local)) continue;
          const isAliased = it.local !== it.imported;
          results.push({
            module: it.imported,
            ...(isAliased ? { namespace: it.local } : { default: it.local }),
          });
        }
      }
    }
  }

  return results;
}
