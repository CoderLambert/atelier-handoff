/**
 * @file 代码片段自动导入引擎的共享类型与纯文本行工具函数。
 * @implementation 提供 Monaco 兼容编辑区间、缺失导入摘要、换行符检测、具名绑定解析与标识符扫描辅助函数。
 * @updated 2026-12-30T05:34:00-08:00
 */
import type { SnippetImportSpec } from '@shared/editor-extensions';

interface AutoImportRange {
  readonly startLineNumber: number;
  readonly startColumn: number;
  readonly endLineNumber: number;
  readonly endColumn: number;
}

export interface AutoImportTextEdit {
  readonly range: AutoImportRange;
  readonly text: string;
}

export interface AutoImportMissingSummary {
  readonly module: string;
  readonly symbols: readonly string[];
  readonly statement: string;
  readonly isTypeOnly?: boolean;
  readonly sideEffect?: boolean;
}

export interface AutoImportPlan {
  readonly edits: readonly AutoImportTextEdit[];
  readonly missing: readonly AutoImportMissingSummary[];
}

export interface ParsedJsNamedItem {
  readonly imported: string;
  readonly local: string;
  readonly raw: string;
  readonly isType?: boolean;
}

export interface ParsedJsImport {
  readonly module: string;
  readonly startLineIdx: number;
  readonly endLineIdx: number;
  readonly isTypeOnly: boolean;
  readonly isSideEffect: boolean;
  readonly defaultName?: string;
  readonly namespaceName?: string;
  readonly named: readonly ParsedJsNamedItem[];
  readonly quote: "'" | '"';
  readonly hasSemi: boolean;
  readonly isMultiLine: boolean;
  readonly indent: string;
}

export interface ParsedPyImport {
  readonly kind: 'from' | 'import';
  readonly module: string;
  readonly startLineIdx: number;
  readonly endLineIdx: number;
  readonly isFuture: boolean;
  readonly items: readonly {
    readonly imported: string;
    readonly local: string;
    readonly raw: string;
  }[];
  readonly isMultiLine: boolean;
  readonly indent: string;
}

export function detectEol(sourceText: string): '\r\n' | '\n' {
  return sourceText.includes('\r\n') ? '\r\n' : '\n';
}

export function splitLines(sourceText: string): string[] {
  return sourceText.split(/\r?\n/u);
}

export function parseNamedSpecItem(raw: string): ParsedJsNamedItem {
  const trimmed = raw.trim();
  const typeMatch = /^type\s+(.+)$/u.exec(trimmed);
  const body = typeMatch?.[1]?.trim() ?? trimmed;
  const asMatch = /^([A-Za-z_$][A-Za-z0-9_$]*)\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/u.exec(body);
  if (asMatch?.[1] && asMatch[2]) {
    return { imported: asMatch[1], local: asMatch[2], raw: trimmed, isType: Boolean(typeMatch) };
  }
  return { imported: body, local: body, raw: trimmed, isType: Boolean(typeMatch) };
}

export function formatImportSpecPreview(
  spec: SnippetImportSpec,
  languageId: string,
  quote: "'" | '"' = "'",
  semi = ';',
): string {
  const isPython = languageId.toLowerCase() === 'python' || languageId.toLowerCase() === 'py';
  if (isPython) {
    if (spec.sideEffect) return `import ${spec.module}`;
    if (spec.named && spec.named.length > 0) {
      return `from ${spec.module} import ${spec.named.join(', ')}`;
    }
    if (spec.namespace) return `import ${spec.module} as ${spec.namespace}`;
    if (spec.default) {
      return spec.default === spec.module
        ? `import ${spec.module}`
        : `import ${spec.module} as ${spec.default}`;
    }
    return `import ${spec.module}`;
  }
  if (spec.sideEffect) return `import ${quote}${spec.module}${quote}${semi}`;
  const prefix = spec.isTypeOnly ? 'import type ' : 'import ';
  if (spec.namespace) {
    return `${prefix}* as ${spec.namespace} from ${quote}${spec.module}${quote}${semi}`;
  }
  const parts: string[] = [];
  if (spec.default) parts.push(spec.default);
  if (spec.named && spec.named.length > 0) {
    parts.push(`{ ${spec.named.join(', ')} }`);
  }
  return `${prefix}${parts.join(', ')} from ${quote}${spec.module}${quote}${semi}`;
}
