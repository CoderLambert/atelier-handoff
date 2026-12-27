/**
 * @file AST Before/After 造规则表单与 Blast Radius 预览标签页组件。
 * @implementation 从 AstRulesModal 拆分出独立视图组件，提供无 $VAR 令牌点击器的极简 Before/After 表单、语言/严重度分段胶囊以及测试与 Blast Radius 预警预览。
 * @updated 2026-12-27T11:34:00-08:00
 */
import type { Dispatch, SetStateAction } from 'react';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import type { AstRulePreviewResponse } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { AST_RULES_BLAST_RADIUS_THRESHOLD } from '../runtime/ast-fix-client';
import { AST_RULE_LANGUAGES, type AstRuleBuilderDraft } from './ast-rules-state';

export interface AstRuleBuilderTabProps {
  readonly draft: AstRuleBuilderDraft;
  readonly setDraft: Dispatch<SetStateAction<AstRuleBuilderDraft>>;
  readonly builderError: string;
  readonly previewResult: AstRulePreviewResponse | null;
  readonly copiedYaml: boolean;
  readonly onCopyYaml: () => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function AstRuleBuilderTab({
  draft,
  setDraft,
  builderError,
  previewResult,
  copiedYaml,
  onCopyYaml,
  t,
}: AstRuleBuilderTabProps) {
  return (
    <>
      <p className="ce-ast-caption">{t('astRules.builderCaption')}</p>

      <div className="ce-modal-grid">
        <label className="ce-modal-field">
          <span className="ce-modal-label">{t('astRules.fieldId')}</span>
          <input
            type="text"
            className="ce-input"
            spellCheck={false}
            placeholder="no-raw-eval"
            value={draft.id}
            onChange={(ev) => setDraft((prev) => ({ ...prev, id: ev.target.value }))}
          />
        </label>

        <div className="ce-modal-field">
          <span className="ce-modal-label">{t('astRules.fieldLanguage')}</span>
          <div className="ce-ast-pills" role="radiogroup" aria-label={t('astRules.fieldLanguage')}>
            {AST_RULE_LANGUAGES.map((lang) => {
              const active = draft.language === lang;
              return (
                <button
                  key={lang}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`ce-ast-pill${active ? ' is-active' : ''}`}
                  onClick={() => setDraft((prev) => ({ ...prev, language: lang }))}
                >
                  {lang}
                </button>
              );
            })}
          </div>
        </div>

        <div className="ce-modal-field">
          <span className="ce-modal-label">{t('astRules.fieldSeverity')}</span>
          <div className="ce-ast-pills" role="radiogroup" aria-label={t('astRules.fieldSeverity')}>
            {(['warning', 'error'] as const).map((sev) => {
              const active = draft.severity === sev;
              return (
                <button
                  key={sev}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`ce-ast-pill${active ? ' is-active' : ''}`}
                  onClick={() => setDraft((prev) => ({ ...prev, severity: sev }))}
                >
                  {sev}
                </button>
              );
            })}
          </div>
        </div>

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

        <label className="ce-modal-field ce-modal-span-full">
          <span className="ce-modal-label">{t('astRules.fieldBeforeCode')}</span>
          <textarea
            className="ce-input ce-ast-code-area"
            spellCheck={false}
            placeholder={t('astRules.beforePlaceholder')}
            value={draft.beforeCode}
            onChange={(ev) => setDraft((prev) => ({ ...prev, beforeCode: ev.target.value }))}
          />
        </label>

        <label className="ce-modal-field ce-modal-span-full">
          <span className="ce-modal-label">{t('astRules.fieldAfterCode')}</span>
          <textarea
            className="ce-input ce-ast-code-area"
            spellCheck={false}
            placeholder={t('astRules.afterPlaceholder')}
            value={draft.afterCode}
            onChange={(ev) => setDraft((prev) => ({ ...prev, afterCode: ev.target.value }))}
          />
        </label>

        <label className="ce-modal-field">
          <span className="ce-modal-label">{t('astRules.fieldValidExamples')}</span>
          <textarea
            className="ce-input ce-ast-code-area"
            spellCheck={false}
            placeholder={t('astRules.examplesPlaceholder')}
            value={draft.validExamplesText}
            onChange={(ev) => setDraft((prev) => ({ ...prev, validExamplesText: ev.target.value }))}
          />
        </label>

        <label className="ce-modal-field">
          <span className="ce-modal-label">{t('astRules.fieldInvalidExamples')}</span>
          <textarea
            className="ce-input ce-ast-code-area"
            spellCheck={false}
            placeholder={t('astRules.beforePlaceholder')}
            value={draft.invalidExamplesText}
            onChange={(ev) =>
              setDraft((prev) => ({ ...prev, invalidExamplesText: ev.target.value }))
            }
          />
        </label>
      </div>

      {builderError && (
        <div className="ce-ext-error-note" role="alert">
          {builderError}
        </div>
      )}

      {previewResult && (
        <div className="ce-ast-preview-section" role="status">
          <div className="ce-ast-preview-head">
            <div className="ce-ast-rule-meta">
              <strong>{t('astRules.previewTestLabel')}</strong>
              <span
                className={`ce-ast-badge ${
                  previewResult.testPassed ? 'ce-ast-badge--zero' : 'ce-ast-badge--error'
                }`}
              >
                {previewResult.testPassed ? t('astRules.testPassed') : t('astRules.testFailed')}
              </span>
              <span className="ce-ast-badge ce-tabular-nums">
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
              <AlertTriangle size={16} className="ce-ast-blast-warning-icon" aria-hidden="true" />
              <span>
                {t('astRules.blastRadiusWarning', {
                  count: previewResult.blastRadiusCount,
                  threshold: AST_RULES_BLAST_RADIUS_THRESHOLD,
                })}
              </span>
            </div>
          )}

          {previewResult.testOutput && (
            <pre className="ce-modal-test-stderr">{previewResult.testOutput}</pre>
          )}

          <pre className="ce-ast-yaml-pre">{previewResult.yaml}</pre>

          {previewResult.sampleMatches.length > 0 && (
            <div className="ce-ast-samples">
              <span className="ce-modal-label">{t('astRules.sampleMatchesLabel')}</span>
              {previewResult.sampleMatches.map((m, idx) => (
                <div key={`${m.filePath}:${m.line}:${idx}`} className="ce-ast-sample-row">
                  <span className="ce-ast-sample-loc">{`${m.filePath}:${m.line}`}</span>
                  <span className="ce-ast-sample-snippet">{m.snippet}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
