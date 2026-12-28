/**
 * @file 问题面板的诊断来源分类、组合筛选、按文件/按规则分组与发送 AI 修复提示词纯函数模块。
 * @implementation 从 ProblemsDrawer 拆离纯数据转换逻辑，支持 Oxlint/TypeScript/AST 来源筛选、按规则频次降序聚合及批量 AI 修复上下文构造。
 * @updated 2026-12-28T15:00:00-08:00
 */
import type { LspDiagnostic } from '@atelier/plugin-sdk';

export type ProblemSeverityFilter = 'all' | 'error' | 'warning';
export type ProblemSourceFilter = 'all' | 'oxlint' | 'typescript' | 'ast-grep';
export type ProblemGroupBy = 'file' | 'rule';

export interface ProblemGroup {
  readonly key: string;
  readonly label: string;
  readonly dir?: string;
  readonly items: readonly LspDiagnostic[];
}

export function classifyDiagnosticSource(
  diag: LspDiagnostic,
): 'oxlint' | 'typescript' | 'ast-grep' | 'other' {
  const src = (diag.source ?? '').toLowerCase();
  const srv = (diag.serverId ?? '').toLowerCase();
  if (src === 'oxc' || src === 'oxlint' || srv === 'oxlint' || srv === 'oxlint-workspace') {
    return 'oxlint';
  }
  if (src === 'ast-grep' || srv === 'ast-grep') {
    return 'ast-grep';
  }
  if (src === 'ts' || src === 'typescript' || srv === 'typescript') {
    return 'typescript';
  }
  return 'other';
}

export function filterDiagnostics(
  diagnostics: readonly LspDiagnostic[],
  criteria: {
    readonly severity: ProblemSeverityFilter;
    readonly source: ProblemSourceFilter;
    readonly query: string;
  },
): LspDiagnostic[] {
  const q = criteria.query.trim().toLowerCase();
  return diagnostics.filter((item) => {
    if (criteria.severity !== 'all' && item.severity !== criteria.severity) return false;
    if (criteria.source !== 'all' && classifyDiagnosticSource(item) !== criteria.source) {
      return false;
    }
    if (q) {
      const hay =
        `${item.path} ${item.code ?? ''} ${item.source ?? ''} ${item.message}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function splitDirAndName(filePath: string): { readonly dir: string; readonly name: string } {
  const normalized = filePath.replace(/\\/gu, '/');
  const slashIdx = normalized.lastIndexOf('/');
  if (slashIdx < 0) return { dir: '', name: normalized };
  return { dir: normalized.slice(0, slashIdx + 1), name: normalized.slice(slashIdx + 1) };
}

function formatRuleGroupKey(item: LspDiagnostic): string {
  const src = item.source?.trim() || item.serverId?.trim() || '';
  const code = item.code !== undefined ? String(item.code).trim() : '';
  if (src && code) return `${src} · ${code}`;
  return code || src || 'diagnostic';
}

export function groupDiagnostics(
  diagnostics: readonly LspDiagnostic[],
  options: {
    readonly groupBy: ProblemGroupBy;
    readonly currentFilePath: string;
  },
): ProblemGroup[] {
  const map = new Map<string, LspDiagnostic[]>();
  if (options.groupBy === 'file') {
    for (const item of diagnostics) {
      const list = map.get(item.path) ?? [];
      list.push(item);
      map.set(item.path, list);
    }
    return [...map.entries()]
      .sort(([a], [b]) => {
        if (a === options.currentFilePath) return -1;
        if (b === options.currentFilePath) return 1;
        return a.localeCompare(b);
      })
      .map(([path, items]) => {
        const { dir, name } = splitDirAndName(path);
        return { key: path, label: name, dir, items };
      });
  }

  for (const item of diagnostics) {
    const ruleKey = formatRuleGroupKey(item);
    const list = map.get(ruleKey) ?? [];
    list.push(item);
    map.set(ruleKey, list);
  }
  return [...map.entries()]
    .sort(([keyA, listA], [keyB, listB]) => {
      if (listB.length !== listA.length) return listB.length - listA.length;
      return keyA.localeCompare(keyB);
    })
    .map(([ruleKey, items]) => ({ key: ruleKey, label: ruleKey, items }));
}

function extractSurroundingLines(
  content: string | undefined,
  targetLine: number,
  radius = 10,
): string | null {
  if (!content || targetLine < 1) return null;
  const lines = content.replace(/\r\n?/gu, '\n').split('\n');
  if (lines.length === 0) return null;
  const clamped = Math.min(lines.length, Math.max(1, Math.trunc(targetLine)));
  const start = Math.max(1, clamped - radius);
  const end = Math.min(lines.length, clamped + radius);
  const width = String(end).length;
  const out: string[] = [];
  for (let lineNo = start; lineNo <= end; lineNo += 1) {
    const marker = lineNo === clamped ? '> ' : '  ';
    out.push(`${marker}${String(lineNo).padStart(width, ' ')} | ${lines[lineNo - 1] ?? ''}`);
  }
  const joined = out.join('\n');
  return joined.length > 2400 ? `${joined.slice(0, 2400)}\n// ... (truncated)` : joined;
}

export function buildProblemsAiFixPrompt(
  diagnostics: readonly LspDiagnostic[],
  tabContentByPath: ReadonlyMap<string, string> | undefined,
  locale: 'zh' | 'en' = 'zh',
  maxItems = 20,
): string {
  if (diagnostics.length === 0) return '';
  const isZh = locale === 'zh';

  const firstDiag = diagnostics[0];
  if (diagnostics.length === 1 && firstDiag) {
    const diag = firstDiag;
    const loc = `${diag.path}:${diag.line}:${diag.column}`;
    const meta = [diag.source, diag.code !== undefined ? String(diag.code) : '', diag.severity]
      .filter(Boolean)
      .join(' · ');
    const snippet = extractSurroundingLines(tabContentByPath?.get(diag.path), diag.line);
    const fence = snippet?.includes('```') ? '~~~~' : '```';
    const parts = isZh
      ? [
          `请修复以下诊断问题：`,
          `- 位置：\`${loc}\``,
          `- 来源/规则：\`${meta}\``,
          `- 报错信息：${diag.message}`,
        ]
      : [
          `Please fix the following diagnostic issue:`,
          `- Location: \`${loc}\``,
          `- Source/Rule: \`${meta}\``,
          `- Message: ${diag.message}`,
        ];
    if (snippet) {
      parts.push(
        isZh
          ? `\n当前编辑器上下文代码（含未保存修改）：\n${fence}\n${snippet}\n${fence}`
          : `\nSurrounding editor code (including unsaved edits):\n${fence}\n${snippet}\n${fence}`,
      );
    }
    parts.push(
      isZh
        ? `\n要求：请按仓库 \`.oxlintrc.json\` 与既有代码规范根治此问题，直接应用最小改动，禁止通过 \`// oxlint-disable\` 或 \`// eslint-disable\` 注释绕过。`
        : `\nConstraints: Fix the root cause cleanly following \`.oxlintrc.json\` and project conventions. Apply minimal edits directly and do NOT bypass with \`// oxlint-disable\` or \`// eslint-disable\` comments.`,
    );
    return parts.join('\n');
  }

  const shown = diagnostics.slice(0, maxItems);
  const overflow = diagnostics.length - shown.length;
  const header = isZh
    ? `请批量修复以下 ${diagnostics.length} 条诊断问题：`
    : `Please batch-fix the following ${diagnostics.length} diagnostic issues:`;
  const rows = shown.map((diag, idx) => {
    const meta = [diag.source, diag.code !== undefined ? String(diag.code) : '', diag.severity]
      .filter(Boolean)
      .join(' · ');
    return `${idx + 1}. \`${diag.path}:${diag.line}:${diag.column}\` [${meta}] — ${diag.message}`;
  });
  if (overflow > 0) {
    rows.push(
      isZh
        ? `（另有 ${overflow} 条同类问题未展开，请一并检查）`
        : `(... and ${overflow} more related issues; please check them as well)`,
    );
  }
  const footer = isZh
    ? `\n要求：请按仓库 \`.oxlintrc.json\` 与既有代码规范根治以上问题，直接应用最小安全改动，禁止使用 \`// oxlint-disable\` 或 \`// eslint-disable\` 注释绕过。`
    : `\nConstraints: Fix the root causes cleanly following \`.oxlintrc.json\` and project conventions. Apply minimal safe edits directly and do NOT bypass with \`// oxlint-disable\` or \`// eslint-disable\` comments.`;
  return [header, ...rows, footer].join('\n');
}

export function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

const splitLinesCache = new WeakMap<ReadonlyMap<string, string>, Map<string, readonly string[]>>();

export function extractLineSnippet(
  tabContentByPath: ReadonlyMap<string, string> | undefined,
  filePath: string,
  lineNumber: number,
): string | null {
  if (!tabContentByPath || lineNumber < 1) return null;
  const content = tabContentByPath.get(filePath);
  if (!content) return null;
  let perMap = splitLinesCache.get(tabContentByPath);
  if (!perMap) {
    perMap = new Map();
    splitLinesCache.set(tabContentByPath, perMap);
  }
  let lines = perMap.get(filePath);
  if (!lines) {
    lines = content.split(/\r?\n/);
    perMap.set(filePath, lines);
  }
  const raw = lines[lineNumber - 1];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 160) : null;
}
