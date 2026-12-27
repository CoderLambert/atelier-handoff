/**
 * @file AST 规则管理弹窗与行内 AI 修复预览的纯状态归约与校验辅助函数。
 * @implementation 零 React/DOM/Node 依赖，提供 SSE 事件到 AtelierInlineDiffPreview 的纯转换、规则目录与本地偏好合并、Before/After 表单校验（含 removeMatch 删除模式）及聊天引用升级格式化。
 * @updated 2026-12-27T13:18:00-08:00
 */
import type { AtelierInlineDiffPreview, LspDiagnostic } from '@atelier/plugin-sdk';
import type {
  AstRuleLanguage,
  AstRulePreference,
  AstRulePreviewRequest,
  AstRuleSummary,
} from '@atelier/plugin-sdk';
import type { AstFixSseEvent, AstFixStep } from '@atelier/plugin-sdk';
import { formatCodeReferenceForChat } from '../ai-link-utils.js';

export const AST_RULE_LANGUAGES: readonly AstRuleLanguage[] = [
  'typescript',
  'tsx',
  'javascript',
  'jsx',
  'css',
  'html',
];

const KEBAB_RULE_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export interface MergedAstRuleItem {
  readonly rule: AstRuleSummary;
  readonly enabled: boolean;
  readonly localNote: string;
  readonly hasLocalPreference: boolean;
  readonly updatedAt?: string;
}

export interface AstRuleBuilderDraft {
  readonly id: string;
  readonly language: AstRuleLanguage;
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly beforeCode: string;
  readonly afterCode: string;
  readonly removeMatch: boolean;
  readonly validExamplesText: string;
  readonly invalidExamplesText: string;
}

export type AstRuleBuilderValidationError = 'invalidId' | 'requiredFields' | 'beforeCodeRequired';

export type AstRuleBuilderValidationResult =
  | { readonly ok: true; readonly payload: AstRulePreviewRequest }
  | { readonly ok: false; readonly error: AstRuleBuilderValidationError };

export function createEmptyRuleBuilderDraft(): AstRuleBuilderDraft {
  return {
    id: '',
    language: 'typescript',
    severity: 'warning',
    message: '',
    beforeCode: '',
    afterCode: '',
    removeMatch: false,
    validExamplesText: '',
    invalidExamplesText: '',
  };
}

export function buildInitialInlineDiffPreview(
  diagnostic: LspDiagnostic,
  documentVersion: number,
  statusMessage?: string,
): AtelierInlineDiffPreview {
  const startLine = Math.max(1, diagnostic.line);
  const startCol = Math.max(1, diagnostic.column);
  const endLine = Math.max(startLine, diagnostic.endLine ?? startLine);
  const endCol = Math.max(
    endLine === startLine ? startCol + 1 : 1,
    diagnostic.endColumn ?? startCol + 1,
  );
  return {
    range: {
      line: startLine,
      column: startCol,
      endLine,
      endColumn: endCol,
    },
    previewBefore: '',
    previewAfter: '',
    edits: [],
    documentVersion,
    refineRound: 0,
    conflict: false,
    steps: [],
    ...(statusMessage ? { statusMessage } : {}),
  };
}

function upsertStep(steps: readonly AstFixStep[], nextStep: AstFixStep): readonly AstFixStep[] {
  const idx = steps.findIndex((s) => s.id === nextStep.id);
  if (idx === -1) return [...steps, nextStep];
  const copy = [...steps];
  copy[idx] = nextStep;
  return copy;
}

/**
 * Pure reducer mapping each `AstFixSseEvent` into the controlled `AtelierInlineDiffPreview`.
 */
export function buildInlineDiffPreviewFromEvent(
  prev: AtelierInlineDiffPreview | null,
  event: AstFixSseEvent,
  diagnostic: LspDiagnostic,
  currentDocumentVersion: number,
): AtelierInlineDiffPreview | null {
  const base = prev ?? buildInitialInlineDiffPreview(diagnostic, currentDocumentVersion);

  switch (event.type) {
    case 'status':
      return {
        ...base,
        statusMessage: event.message,
      };
    case 'step':
      return {
        ...base,
        steps: upsertStep(base.steps, event.step),
      };
    case 'proposal': {
      const firstEdit = event.edits[0];
      return {
        ...base,
        range: firstEdit?.range ?? base.range,
        previewBefore: event.previewBefore,
        previewAfter: event.previewAfter,
        edits: event.edits,
        documentVersion: event.documentVersion,
        refineRound: event.refineRound,
        conflict: event.documentVersion !== currentDocumentVersion,
        steps: event.steps,
        statusMessage: undefined,
      };
    }
    case 'degraded': {
      const firstCandidate = event.candidateEdits?.[0];
      const suffix = event.remainingErrors.length > 0 ? ` (${event.remainingErrors[0]})` : '';
      return {
        ...base,
        range: firstCandidate?.range ?? base.range,
        edits: event.candidateEdits ?? base.edits,
        statusMessage: `${event.message}${suffix}`,
      };
    }
    case 'error':
      return {
        ...base,
        statusMessage: `${event.code}: ${event.message}`,
      };
    case 'done':
      return base;
    default:
      return base;
  }
}

export function mergeRulesWithPreferences(
  rules: readonly AstRuleSummary[],
  preferences: readonly AstRulePreference[],
): readonly MergedAstRuleItem[] {
  const prefByRuleId = new Map<string, AstRulePreference>();
  for (const pref of preferences) {
    prefByRuleId.set(pref.ruleId, pref);
  }
  return rules.map((rule) => {
    const pref = prefByRuleId.get(rule.id) ?? prefByRuleId.get(rule.canonicalId);
    return {
      rule,
      enabled: pref ? pref.enabled : true,
      localNote: pref ? pref.localNote : '',
      hasLocalPreference: Boolean(pref),
      ...(pref?.updatedAt ? { updatedAt: pref.updatedAt } : {}),
    };
  });
}

export const AST_RULE_MAX_EXAMPLES = 5;

export function splitExamples(raw: string): string[] {
  return raw
    .split(/\r?\n-{3,}\r?\n|\r?\n\s*\r?\n/u)
    .map((block) => block.trim())
    .filter(Boolean)
    .slice(0, AST_RULE_MAX_EXAMPLES);
}

export function validateAstRuleBuilderInput(
  draft: AstRuleBuilderDraft,
): AstRuleBuilderValidationResult {
  const id = draft.id.trim();
  const message = draft.message.trim();
  const beforeCode = draft.beforeCode.trim();
  const afterCode = draft.afterCode.trim();

  if (!KEBAB_RULE_ID_RE.test(id)) {
    return { ok: false, error: 'invalidId' };
  }
  if (!message) {
    return { ok: false, error: 'requiredFields' };
  }
  if (!beforeCode) {
    return { ok: false, error: 'beforeCodeRequired' };
  }

  return {
    ok: true,
    payload: {
      id,
      language: draft.language,
      severity: draft.severity,
      message,
      beforeCode,
      ...(draft.removeMatch ? { removeMatch: true } : afterCode ? { afterCode } : {}),
      validExamples: splitExamples(draft.validExamplesText),
      invalidExamples: splitExamples(draft.invalidExamplesText),
    },
  };
}

export function formatEscalatedFixQuote(
  filePath: string,
  diagnostic: LspDiagnostic,
  preview: AtelierInlineDiffPreview | null,
): string {
  const snippet = preview?.previewBefore?.trim() || undefined;
  const codeBlock = formatCodeReferenceForChat({
    path: filePath,
    startLine: diagnostic.line,
    endLine: diagnostic.endLine ?? diagnostic.line,
    snippet,
  });
  const sourceLabel = [diagnostic.source, diagnostic.code].filter(Boolean).join(' ');
  const header = sourceLabel ? `[${sourceLabel}] ${diagnostic.message}` : diagnostic.message;
  const proposed = preview?.previewAfter?.trim()
    ? `\nProposed patch:\n\`\`\`\n${preview.previewAfter.trim()}\n\`\`\``
    : '';
  return `${header}\n${codeBlock}${proposed}`;
}
