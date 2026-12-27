/**
 * @file 单条 AST 规则卡片组件（本地偏好开关、备注及可折叠正反例与 YAML 预览）。
 * @implementation 展示规则元信息、启用开关、本地备注输入，并按需展开 rule-tests 正反例代码对比、规则说明与 YAML 定义，支持一键载入到 Before/After 造规则器。
 * @updated 2026-12-27T12:16:00-08:00
 */
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import type { AstRuleSummary } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';

export interface AstRuleCardProps {
  readonly rule: AstRuleSummary;
  readonly enabled: boolean;
  readonly localNote: string;
  readonly noteValue: string;
  readonly isSaving: boolean;
  readonly expanded: boolean;
  readonly onToggleExpanded: () => void;
  readonly onToggleEnabled: () => void;
  readonly onChangeNote: (next: string) => void;
  readonly onSaveNote: () => void;
  readonly onLoadInBuilder: (rule: AstRuleSummary) => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function AstRuleCard({
  rule,
  enabled,
  localNote,
  noteValue,
  isSaving,
  expanded,
  onToggleExpanded,
  onToggleEnabled,
  onChangeNote,
  onSaveNote,
  onLoadInBuilder,
  t,
}: AstRuleCardProps) {
  const invalidExamples = rule.examples?.invalid ?? [];
  const validExamples = rule.examples?.valid ?? [];
  const hasExamples = invalidExamples.length > 0 || validExamples.length > 0;
  const hasPreview = Boolean(hasExamples || rule.note || rule.yamlSnippet);

  return (
    <div className="ce-ast-rule-card" data-enabled={enabled}>
      <div className="ce-ast-rule-head">
        <div className="ce-ast-rule-meta">
          <span className="ce-ast-rule-id">{rule.id}</span>
          <span className="ce-ast-badge">{rule.language}</span>
          <span
            className={`ce-ast-badge ${
              rule.severity === 'error' ? 'ce-ast-badge--error' : 'ce-ast-badge--warning'
            }`}
          >
            {rule.severity}
          </span>
          <span
            className={`ce-ast-badge ${
              rule.fixStrategy === 'deterministic' ? 'ce-ast-badge--zero' : 'ce-ast-badge--ai'
            }`}
          >
            {rule.fixStrategy === 'deterministic'
              ? t('astRules.badgeZeroToken')
              : t('astRules.badgeAiFix')}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={t('astRules.toggleRuleAria', { id: rule.id })}
          disabled={isSaving}
          className="ce-ext-switch"
          data-checked={enabled}
          onClick={onToggleEnabled}
        >
          <span className="ce-ext-switch-thumb" />
        </button>
      </div>

      <p className="ce-ast-rule-msg">{rule.message}</p>

      <div className="ce-ast-rule-subrow">
        <span className="ce-ast-rule-source">{rule.sourcePath}</span>
        {hasPreview && (
          <div className="ce-ast-rule-actions">
            <button
              type="button"
              className="ce-ast-inline-btn"
              aria-expanded={expanded}
              onClick={onToggleExpanded}
            >
              {expanded ? (
                <ChevronUp size={12} aria-hidden="true" />
              ) : (
                <ChevronDown size={12} aria-hidden="true" />
              )}
              <span>{expanded ? t('astRules.hideExamples') : t('astRules.showExamples')}</span>
            </button>
            <button
              type="button"
              className="ce-ast-inline-btn"
              onClick={() => onLoadInBuilder(rule)}
            >
              <Sparkles size={11} aria-hidden="true" />
              <span>{t('astRules.loadInBuilder')}</span>
            </button>
          </div>
        )}
      </div>

      {expanded && hasPreview && (
        <div className="ce-ast-example-panel">
          {rule.note && <p className="ce-ast-rule-note">{rule.note}</p>}

          {hasExamples && (
            <div className="ce-ast-examples-grid">
              {invalidExamples.length > 0 && (
                <div className="ce-ast-example-box ce-ast-example-box--invalid">
                  <div className="ce-ast-example-title">{t('astRules.invalidExamplesTitle')}</div>
                  <div className="ce-ast-example-list">
                    {invalidExamples.map((snippet, idx) => (
                      <pre key={`inv-${idx}`} className="ce-ast-example-code">
                        {snippet}
                      </pre>
                    ))}
                  </div>
                </div>
              )}

              {validExamples.length > 0 && (
                <div className="ce-ast-example-box ce-ast-example-box--valid">
                  <div className="ce-ast-example-title">{t('astRules.validExamplesTitle')}</div>
                  <div className="ce-ast-example-list">
                    {validExamples.map((snippet, idx) => (
                      <pre key={`val-${idx}`} className="ce-ast-example-code">
                        {snippet}
                      </pre>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {rule.yamlSnippet && (
            <details className="ce-ast-yaml-details">
              <summary className="ce-ast-yaml-summary">{t('astRules.ruleYamlTitle')}</summary>
              <pre className="ce-ast-yaml-preview">{rule.yamlSnippet}</pre>
            </details>
          )}
        </div>
      )}

      <div className="ce-ast-note-row">
        <input
          type="text"
          className="ce-input"
          placeholder={t('astRules.localNotePlaceholder')}
          aria-label={t('astRules.localNoteAria', { id: rule.id })}
          value={noteValue}
          maxLength={500}
          onChange={(ev) => onChangeNote(ev.target.value)}
        />
        <button
          type="button"
          className="ce-btn ce-btn-outline"
          disabled={isSaving || noteValue === localNote}
          onClick={onSaveNote}
        >
          {isSaving ? t('customLsp.saving') : t('extensions.save')}
        </button>
      </div>
    </div>
  );
}
