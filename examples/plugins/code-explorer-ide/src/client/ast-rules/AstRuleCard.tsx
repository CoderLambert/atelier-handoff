/**
 * @file 单条 AST 规则紧凑卡片组件（高密度摘要 + 折叠语法高亮正反例、YAML 与本地备注编辑）。
 * @implementation 默认折叠态仅保留规则 ID、语言/严重度/策略徽标、本地备注指示、启停开关、诊断文案与操作按钮；展开后展示语法高亮的正反例对比、规则说明、YAML 定义与本地备注编辑器。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { ChevronDown, ChevronUp, Sparkles, StickyNote } from 'lucide-react';
import type { AstRuleSummary } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { AstCodeBlock } from './AstCodeBlock';
import { HostTooltip } from '../host-ui-registry';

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
  const hasNote = localNote.trim().length > 0;

  return (
    <div className="ce-ast-rule-card" data-enabled={enabled} data-expanded={expanded}>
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
          {hasNote && !expanded && (
            <HostTooltip content={localNote}>
              <span className="ce-ast-badge ce-ast-badge--note">
                <StickyNote size={10} aria-hidden="true" />
                <span className="ce-ast-note-chip-text">{localNote}</span>
              </span>
            </HostTooltip>
          )}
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

      <div className="ce-ast-rule-body-row">
        <p className="ce-ast-rule-msg">{rule.message}</p>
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
          <button type="button" className="ce-ast-inline-btn" onClick={() => onLoadInBuilder(rule)}>
            <Sparkles size={11} aria-hidden="true" />
            <span>{t('astRules.loadInBuilder')}</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="ce-ast-example-panel">
          <div className="ce-ast-detail-meta">
            {rule.note && <p className="ce-ast-rule-note">{rule.note}</p>}
            <span className="ce-ast-rule-source">{rule.sourcePath}</span>
          </div>

          {hasExamples && (
            <div className="ce-ast-examples-grid">
              {invalidExamples.length > 0 && (
                <div className="ce-ast-example-box ce-ast-example-box--invalid">
                  <div className="ce-ast-example-title">{t('astRules.invalidExamplesTitle')}</div>
                  <div className="ce-ast-example-list">
                    {invalidExamples.map((snippet, idx) => (
                      <AstCodeBlock
                        key={`inv-${idx}`}
                        code={snippet}
                        language={rule.language}
                        className="ce-ast-example-code"
                      />
                    ))}
                  </div>
                </div>
              )}

              {validExamples.length > 0 && (
                <div className="ce-ast-example-box ce-ast-example-box--valid">
                  <div className="ce-ast-example-title">{t('astRules.validExamplesTitle')}</div>
                  <div className="ce-ast-example-list">
                    {validExamples.map((snippet, idx) => (
                      <AstCodeBlock
                        key={`val-${idx}`}
                        code={snippet}
                        language={rule.language}
                        className="ce-ast-example-code"
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {rule.yamlSnippet && (
            <details className="ce-ast-yaml-details">
              <summary className="ce-ast-yaml-summary">{t('astRules.ruleYamlTitle')}</summary>
              <AstCodeBlock
                code={rule.yamlSnippet}
                language="yaml"
                showLineNumbers
                className="ce-ast-yaml-preview"
              />
            </details>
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
      )}
    </div>
  );
}
