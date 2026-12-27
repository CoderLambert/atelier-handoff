/**
 * @file AST Before/After 造规则双栏工作区组件（左侧编辑 + 右侧实时语法高亮测试与影响面预览）。
 * @implementation 采用桌面双栏分屏与窄屏单栏自适应布局：左侧聚焦核心 Before/After 模式与可折叠测试用例，右侧常驻展示 ast-grep test 状态、语法高亮 YAML、爆炸半径预警与命中样本。
 * @updated 2026-12-27T12:42:00-08:00
 */
import type { Dispatch, SetStateAction } from 'react';
import { AlertTriangle, Check, Copy, Play } from 'lucide-react';
import type { AstRulePreviewResponse } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { AST_RULES_BLAST_RADIUS_THRESHOLD } from '../runtime/ast-fix-client';
import { AstCodeBlock } from './AstCodeBlock';
import { AST_RULE_LANGUAGES, type AstRuleBuilderDraft } from './ast-rules-state';

export interface AstRuleBuilderTabProps {
  readonly draft: AstRuleBuilderDraft;
  readonly setDraft: Dispatch<SetStateAction<AstRuleBuilderDraft>>;
  readonly builderError: string;
  readonly previewing: boolean;
  readonly previewResult: AstRulePreviewResponse | null;
  readonly copiedYaml: boolean;
  readonly onCopyYaml: () => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function AstRuleBuilderTab({
  draft,
  setDraft,
  builderError,
  previewing,
  previewResult,
  copiedYaml,
  onCopyYaml,
  t,
}: AstRuleBuilderTabProps) {
  const hasTestExamples =
    draft.validExamplesText.trim().length > 0 || draft.invalidExamplesText.trim().length > 0;

  return (
    <div className="ce-ast-builder-split">
      <div className="ce-ast-builder-editor">
        <div className="ce-ast-builder-row-2">
          <label className="ce-modal-field">
            <span className="ce-modal-label">{t('astRules.fieldId')}</span>
            <input
              type="text"
              className="ce-input"
              placeholder="no-raw-eval"
              value={draft.id}
              onChange={(ev) => setDraft((prev) => ({ ...prev, id: ev.target.value }))}
            />
          </label>
          <label className="ce-modal-field">
            <span className="ce-modal-label">{t('astRules.fieldMessage')}</span>
            <input
              type="text"
              className="ce-input"
              placeholder={t('astRules.messagePlaceholder')}
              value={draft.message}
              onChange={(ev) => setDraft((prev) => ({ ...prev, message: ev.target.value }))}
            />
          </label>
        </div>

        <div className="ce-ast-builder-row-2">
          <div className="ce-modal-field">
            <span className="ce-modal-label">{t('astRules.fieldLanguage')}</span>
            <div
              className="ce-ast-pills"
              role="radiogroup"
              aria-label={t('astRules.fieldLanguage')}
            >
              {AST_RULE_LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  role="radio"
                  aria-checked={draft.language === lang}
                  className="ce-ast-pill"
                  data-active={draft.language === lang}
                  onClick={() => setDraft((prev) => ({ ...prev, language: lang }))}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>

          <div className="ce-modal-field">
            <span className="ce-modal-label">{t('astRules.fieldSeverity')}</span>
            <div
              className="ce-ast-pills"
              role="radiogroup"
              aria-label={t('astRules.fieldSeverity')}
            >
              {(['warning', 'error'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  role="radio"
                  aria-checked={draft.severity === sev}
                  className="ce-ast-pill"
                  data-active={draft.severity === sev}
                  onClick={() => setDraft((prev) => ({ ...prev, severity: sev }))}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>
        </div>

        <label className="ce-modal-field">
          <span className="ce-ast-field-label-row">
            <span className="ce-modal-label">{t('astRules.fieldBeforeCode')}</span>
            <span className="ce-ast-field-hint">{t('astRules.metavarHint')}</span>
          </span>
          <textarea
            className="ce-input ce-ast-code-area"
            placeholder={t('astRules.beforePlaceholder')}
            value={draft.beforeCode}
            onChange={(ev) => setDraft((prev) => ({ ...prev, beforeCode: ev.target.value }))}
          />
        </label>

        <label className="ce-modal-field">
          <span className="ce-modal-label">{t('astRules.fieldAfterCode')}</span>
          <textarea
            className="ce-input ce-ast-code-area ce-ast-code-area--compact"
            placeholder={t('astRules.afterPlaceholder')}
            value={draft.afterCode}
            onChange={(ev) => setDraft((prev) => ({ ...prev, afterCode: ev.target.value }))}
          />
        </label>

        <details className="ce-ast-examples-details" open={hasTestExamples}>
          <summary className="ce-ast-yaml-summary">{t('astRules.testExamplesSection')}</summary>
          <div className="ce-ast-builder-row-2">
            <label className="ce-modal-field">
              <span className="ce-modal-label">{t('astRules.fieldValidExamples')}</span>
              <textarea
                className="ce-input ce-ast-code-area ce-ast-code-area--compact"
                placeholder={t('astRules.examplesPlaceholder')}
                value={draft.validExamplesText}
                onChange={(ev) =>
                  setDraft((prev) => ({ ...prev, validExamplesText: ev.target.value }))
                }
              />
            </label>
            <label className="ce-modal-field">
              <span className="ce-modal-label">{t('astRules.fieldInvalidExamples')}</span>
              <textarea
                className="ce-input ce-ast-code-area ce-ast-code-area--compact"
                placeholder={t('astRules.beforePlaceholder')}
                value={draft.invalidExamplesText}
                onChange={(ev) =>
                  setDraft((prev) => ({ ...prev, invalidExamplesText: ev.target.value }))
                }
              />
            </label>
          </div>
        </details>
      </div>

      <div className="ce-ast-builder-preview-pane">
        {builderError && (
          <div className="ce-ext-error-note" role="alert">
            {builderError}
          </div>
        )}

        {previewing ? (
          <div className="ce-ast-preview-empty">
            <span>{t('astRules.previewRunningHint')}</span>
          </div>
        ) : !previewResult ? (
          <div className="ce-ast-preview-empty">
            <Play size={16} aria-hidden="true" />
            <span>{t('astRules.previewEmptyHint')}</span>
          </div>
        ) : (
          <div className="ce-ast-preview-card">
            <div className="ce-ast-preview-head">
              <div className="ce-ast-preview-status">
                <strong>{t('astRules.previewTestLabel')}</strong>
                <span
                  className={`ce-ast-badge ${
                    previewResult.testPassed ? 'ce-ast-badge--zero' : 'ce-ast-badge--error'
                  }`}
                >
                  {previewResult.testPassed ? t('astRules.testPassed') : t('astRules.testFailed')}
                </span>
                <span
                  className={`ce-ast-badge ${
                    previewResult.blastRadiusWarning ? 'ce-ast-badge--warning' : ''
                  }`}
                >
                  {t('astRules.blastRadiusCount', { count: previewResult.blastRadiusCount })}
                </span>
              </div>
              <button type="button" className="ce-btn ce-btn-outline" onClick={onCopyYaml}>
                {copiedYaml ? (
                  <Check size={12} aria-hidden="true" />
                ) : (
                  <Copy size={12} aria-hidden="true" />
                )}
                <span>{copiedYaml ? t('extensions.copied') : t('astRules.copyYaml')}</span>
              </button>
            </div>

            {previewResult.blastRadiusWarning && (
              <div className="ce-ast-blast-warning" role="alert">
                <AlertTriangle size={14} className="ce-ast-blast-warning-icon" aria-hidden="true" />
                <span>
                  {t('astRules.blastRadiusWarning', {
                    count: previewResult.blastRadiusCount,
                    threshold: AST_RULES_BLAST_RADIUS_THRESHOLD,
                  })}
                </span>
              </div>
            )}

            <div className="ce-ast-preview-section">
              <span className="ce-modal-label">{t('astRules.ruleYamlTitle')}</span>
              <AstCodeBlock
                code={previewResult.yaml}
                language="yaml"
                showLineNumbers
                className="ce-ast-yaml-preview"
              />
            </div>

            {previewResult.testOutput && (
              <details className="ce-ast-yaml-details" open={!previewResult.testPassed}>
                <summary className="ce-ast-yaml-summary">{t('astRules.testOutputTitle')}</summary>
                <pre className="ce-ast-test-output">{previewResult.testOutput}</pre>
              </details>
            )}

            {previewResult.sampleMatches.length > 0 && (
              <div className="ce-ast-samples">
                <span className="ce-modal-label">{t('astRules.sampleMatchesLabel')}</span>
                {previewResult.sampleMatches.map((match, idx) => (
                  <div
                    key={`${match.filePath}:${match.line}:${idx}`}
                    className="ce-ast-sample-item"
                  >
                    <span className="ce-ast-sample-loc">
                      {match.filePath}:{match.line}
                    </span>
                    <AstCodeBlock
                      code={match.snippet}
                      language={draft.language}
                      className="ce-ast-sample-code"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
