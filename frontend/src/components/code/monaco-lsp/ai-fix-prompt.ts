/**
 * @file 构造发送给 Agent 对话的结构化诊断修复提示词。
 * @implementation 悬停链接仅携带定位及模型版本。支持单条诊断与按文件/按规则批量诊断，自动附带未保存缓冲区前后约 10 行上下文源码及 `.oxlintrc.json` 根治约束（禁止使用 `oxlint-disable` 绕过）。
 * @updated 2027-01-01T03:20:00+08:00
 */
import type { LspDiagnostic } from '@shared/lsp';

const DEFAULT_SNIPPET_RADIUS = 10;
const DEFAULT_MAX_BATCH_ITEMS = 20;
const MAX_SNIPPET_CHARS = 2400;

export function extractSurroundingCodeSnippet(
  content: string | undefined,
  targetLine: number,
  radius = DEFAULT_SNIPPET_RADIUS,
): string | null {
  if (!content || targetLine < 1) return null;
  const lines = content.replace(/\r\n?/gu, '\n').split('\n');
  if (lines.length === 0) return null;
  const clampedTarget = Math.min(lines.length, Math.max(1, Math.trunc(targetLine)));
  const start = Math.max(1, clampedTarget - Math.max(0, radius));
  const end = Math.min(lines.length, clampedTarget + Math.max(0, radius));
  const width = String(end).length;
  const formatted: string[] = [];
  for (let lineNo = start; lineNo <= end; lineNo += 1) {
    const marker = lineNo === clampedTarget ? '> ' : '  ';
    const num = String(lineNo).padStart(width, ' ');
    formatted.push(`${marker}${num} | ${lines[lineNo - 1] ?? ''}`);
  }
  const joined = formatted.join('\n');
  return joined.length > MAX_SNIPPET_CHARS
    ? `${joined.slice(0, MAX_SNIPPET_CHARS)}\n// ... (truncated)`
    : joined;
}

export interface DiagnosticAiFixPromptInput {
  readonly diagnostics: readonly LspDiagnostic[];
  readonly fileContentByPath?: ReadonlyMap<string, string>;
  readonly locale?: 'zh' | 'en';
  readonly maxItems?: number;
}

function formatRuleMeta(diag: LspDiagnostic): string {
  const parts: string[] = [];
  if (diag.source) parts.push(diag.source);
  if (diag.code !== undefined && String(diag.code).trim()) parts.push(String(diag.code).trim());
  parts.push(diag.severity);
  return parts.join(' · ');
}

export function buildDiagnosticAiFixPrompt(input: DiagnosticAiFixPromptInput): string {
  const { diagnostics, fileContentByPath, locale = 'zh' } = input;
  const maxItems = Math.max(1, Math.trunc(input.maxItems ?? DEFAULT_MAX_BATCH_ITEMS));
  if (diagnostics.length === 0) return '';

  const isZh = locale === 'zh';

  const firstDiag = diagnostics[0];
  if (diagnostics.length === 1 && firstDiag) {
    const diag = firstDiag;
    const loc = `${diag.path}:${diag.line}:${diag.column}`;
    const meta = formatRuleMeta(diag);
    const snippet = extractSurroundingCodeSnippet(fileContentByPath?.get(diag.path), diag.line);
    const fence = snippet?.includes('```') ? '~~~~' : '```';

    const sections: string[] = isZh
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
      sections.push(
        isZh
          ? `\n当前编辑器上下文代码（含未保存修改）：\n${fence}\n${snippet}\n${fence}`
          : `\nSurrounding editor code (including unsaved edits):\n${fence}\n${snippet}\n${fence}`,
      );
    }

    sections.push(
      isZh
        ? `\n要求：请按仓库 \`.oxlintrc.json\` 与既有代码规范根治此问题，直接应用最小改动，禁止通过 \`// oxlint-disable\` 或 \`// eslint-disable\` 注释绕过。`
        : `\nConstraints: Fix the root cause cleanly following \`.oxlintrc.json\` and project conventions. Apply minimal edits directly and do NOT bypass with \`// oxlint-disable\` or \`// eslint-disable\` comments.`,
    );

    return sections.join('\n');
  }

  const shown = diagnostics.slice(0, maxItems);
  const overflow = diagnostics.length - shown.length;
  const header = isZh
    ? `请批量修复以下 ${diagnostics.length} 条诊断问题：`
    : `Please batch-fix the following ${diagnostics.length} diagnostic issues:`;

  const lines = shown.map((diag, idx) => {
    const loc = `${diag.path}:${diag.line}:${diag.column}`;
    const meta = formatRuleMeta(diag);
    return `${idx + 1}. \`${loc}\` [${meta}] — ${diag.message}`;
  });

  if (overflow > 0) {
    lines.push(
      isZh
        ? `（另有 ${overflow} 条同类问题未展开，请一并检查）`
        : `(... and ${overflow} more related issues; please check them as well)`,
    );
  }

  const footer = isZh
    ? `\n要求：请按仓库 \`.oxlintrc.json\` 与既有代码规范根治以上问题，直接应用最小安全改动，禁止使用 \`// oxlint-disable\` 或 \`// eslint-disable\` 注释绕过。`
    : `\nConstraints: Fix the root causes cleanly following \`.oxlintrc.json\` and project conventions. Apply minimal safe edits directly and do NOT bypass with \`// oxlint-disable\` or \`// eslint-disable\` comments.`;

  return [header, ...lines, footer].join('\n');
}

export interface HoverSendToAiLinkInput {
  readonly commandId: string;
  readonly projectId: string;
  readonly filePath: string;
  readonly modelUri: string;
  readonly modelId?: string;
  readonly documentVersion?: number;
  readonly line: number;
  readonly column: number;
  readonly locale: 'zh' | 'en';
}

export function buildHoverSendToAiMarkdown(input: HoverSendToAiLinkInput): {
  readonly value: string;
  readonly isTrusted: { readonly enabledCommands: readonly string[] };
} {
  const label = input.locale === 'zh' ? '✨ 直接发给 AI 修复' : '✨ Send to AI to fix';
  const args = encodeURIComponent(
    JSON.stringify([
      {
        projectId: input.projectId,
        filePath: input.filePath,
        modelUri: input.modelUri,
        modelId: input.modelId,
        documentVersion: input.documentVersion,
        line: input.line,
        column: input.column,
      },
    ]),
  )
    .replace(/\(/gu, '%28')
    .replace(/\)/gu, '%29');
  return {
    value: `[${label}](command:${input.commandId}?${args})`,
    isTrusted: { enabledCommands: [input.commandId] },
  };
}
