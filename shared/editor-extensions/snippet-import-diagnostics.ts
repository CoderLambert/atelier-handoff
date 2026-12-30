/**
 * @file 代码片段声明式自动导入（imports）静态诊断校验辅助模块。
 * @implementation 校验单条代码片段声明的 imports 数量上限与每条导入契约（module/bindings/sideEffect），输出结构化 INVALID_IMPORT_SPEC 诊断。
 * @updated 2026-12-30T05:34:00-08:00
 */
import { MAX_SNIPPET_IMPORTS, snippetImportSpecSchema } from './snippet-schema.js';

export interface SnippetImportDiagnostic {
  readonly code: 'INVALID_IMPORT_SPEC';
  readonly severity: 'error';
  readonly snippetId?: string;
  readonly field: string;
  readonly message: string;
  readonly suggestion: string;
}

export function diagnoseSnippetImports(
  imports: readonly unknown[] | undefined,
  snippetId: string | undefined,
): SnippetImportDiagnostic[] {
  if (!imports || imports.length === 0) return [];
  const diagnostics: SnippetImportDiagnostic[] = [];
  if (imports.length > MAX_SNIPPET_IMPORTS) {
    diagnostics.push({
      code: 'INVALID_IMPORT_SPEC',
      severity: 'error',
      ...(snippetId ? { snippetId } : {}),
      field: 'imports',
      message: `Snippet declares ${imports.length} auto-imports, exceeding limit (${MAX_SNIPPET_IMPORTS}).`,
      suggestion: `Keep at most ${MAX_SNIPPET_IMPORTS} declarative import entries per snippet.`,
    });
  }
  for (let idx = 0; idx < imports.length; idx += 1) {
    const parsed = snippetImportSpecSchema.safeParse(imports[idx]);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      diagnostics.push({
        code: 'INVALID_IMPORT_SPEC',
        severity: 'error',
        ...(snippetId ? { snippetId } : {}),
        field: `imports[${idx}]`,
        message: firstIssue?.message ?? `Invalid auto-import specification at imports[${idx}].`,
        suggestion:
          'Provide a valid module specifier and at least one binding (named, default, namespace) or sideEffect: true.',
      });
    }
  }
  return diagnostics;
}
