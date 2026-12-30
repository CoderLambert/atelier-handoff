/**
 * @file AST Before/After 造规则双栏工作区组件（左侧高亮编辑 + 右侧实时改写与影响面预览）。
 * @implementation 左侧提供紧凑元信息、实时语法高亮 Before/After（含删除命中代码 fix:'' 模式）与错误/正确高亮示例编辑；右侧常驻展示测试状态、修改过期提示、Before→After 示例改写预览、YAML 定义、测试日志与工作区命中样本。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  Check,
  CheckCircle2,
  Copy,
  Play,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { AstRuleLanguage, AstRulePreviewResponse } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { AST_RULES_BLAST_RADIUS_THRESHOLD } from '../runtime/ast-fix-client';
import { AstCodeBlock } from './AstCodeBlock';
import { AstCodeEditor } from './AstCodeEditor';
import { AST_RULE_LANGUAGES, splitExamples, type AstRuleBuilderDraft } from './ast-rules-state';
import { classifyTestOutputLine } from './ast-syntax-highlight';
import { HostTooltip } from '../host-ui-registry';

export interface AstRuleBuilderTabProps {
  readonly draft: AstRuleBuilderDraft;
  readonly setDraft: Dispatch<SetStateAction<AstRuleBuilderDraft>>;
  readonly builderError: string;
  readonly previewing: boolean;
  readonly previewResult: AstRulePreviewResponse | null;
  readonly isPreviewStale: boolean;
  readonly copiedYaml: boolean;
  readonly onCopyYaml: () => void;
  readonly onRunPreview: () => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

const LANGUAGE_SHORT_LABELS: Readonly<Record<AstRuleLanguage, string>> = {
  typescript: 'TS',
  tsx: 'TSX',
  javascript: 'JS',
  jsx: 'JSX',
  css: 'CSS',
  html: 'HTML',
};

export function AstRuleBuilderTab({
  draft,
  setDraft,
  builderError,
  previewing,
  previewResult,
  isPreviewStale,
  copiedYaml,
  onCopyYaml,
  onRunPreview,
  t,
}: AstRuleBuilderTabProps) {
  const [exampleTab, setExampleTab] = useState<'invalid' | 'valid'>('invalid');

  const invalidCount = useMemo(
    () => splitExamples(draft.invalidExamplesText).length,
    [draft.invalidExamplesText],
  );
  const validCount = useMemo(
    () => splitExamples(draft.validExamplesText).length,
    [draft.validExamplesText],
  );
  const previewTestOutput = previewResult?.testOutput;
  const testOutputLines = useMemo(
    () => (previewTestOutput ? previewTestOutput.split('\n') : []),
    [previewTestOutput],
  );
  const exampleResults = previewResult?.exampleResults ?? [];

  return (
    <div className="ce-ast-builder-split">
      <div className="ce-ast-builder-editor">
        <div className="ce-ast-meta-grid">
          <label className="ce-modal-field ce-ast-meta-id">
            <span className="ce-modal-label">{t('astRules.fieldId')}</span>
            <input
              type="text"
              className="ce-input ce-ast-mono-input"
              placeholder="no-raw-eval"
              spellCheck={false}
              value={draft.id}
              onChange={(ev) => setDraft((prev) => ({ ...prev, id: ev.target.value }))}
            />
          </label>

          <div className="ce-modal-field ce-ast-meta-sev">
            <span className="ce-modal-label">{t('astRules.fieldSeverity')}</span>
            <div
              className="ce-ast-segmented"
              role="radiogroup"
              aria-label={t('astRules.fieldSeverity')}
            >
              {(['warning', 'error'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  role="radio"
                  aria-checked={draft.severity === sev}
                  className="ce-ast-seg-btn"
                  data-active={draft.severity === sev}
                  data-tone={sev}
                  onClick={() => setDraft((prev) => ({ ...prev, severity: sev }))}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="ce-modal-field">
          <span className="ce-modal-label">{t('astRules.fieldLanguage')}</span>
          <div
            className="ce-ast-segmented ce-ast-segmented--langs"
            role="radiogroup"
            aria-label={t('astRules.fieldLanguage')}
          >
            {AST_RULE_LANGUAGES.map((lang) => (
              <HostTooltip key={lang} content={lang}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.language === lang}
                  className="ce-ast-seg-btn"
                  data-active={draft.language === lang}
                  onClick={() => setDraft((prev) => ({ ...prev, language: lang }))}
                >
                  {LANGUAGE_SHORT_LABELS[lang]}
                </button>
              </HostTooltip>
            ))}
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

        <div className="ce-modal-field">
          <div className="ce-ast-field-label-row">
            <span className="ce-modal-label">{t('astRules.fieldBeforeCode')}</span>
            <span className="ce-ast-field-hint">{t('astRules.metavarHint')}</span>
          </div>
          <AstCodeEditor
            value={draft.beforeCode}
            onChange={(next) => setDraft((prev) => ({ ...prev, beforeCode: next }))}
            language={draft.language}
            placeholder={t('astRules.beforePlaceholder')}
            ariaLabel={t('astRules.fieldBeforeCode')}
            minHeight={60}
            onSubmitShortcut={onRunPreview}
          />
        </div>

        <div className="ce-modal-field">
          <div className="ce-ast-field-label-row">
            <span className="ce-modal-label">{t('astRules.fieldAfterCode')}</span>
            <button
              type="button"
              role="switch"
              aria-checked={draft.removeMatch}
              className="ce-ast-remove-toggle"
              data-active={draft.removeMatch}
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  removeMatch: !prev.removeMatch,
                }))
              }
            >
              <Trash2 size={11} aria-hidden="true" />
              <span>{t('astRules.removeMatchToggle')}</span>
            </button>
          </div>
          {draft.removeMatch ? (
            <div className="ce-ast-remove-mode-box">
              <Trash2 size={13} aria-hidden="true" />
              <span>{t('astRules.removeMatchHint')}</span>
            </div>
          ) : (
            <AstCodeEditor
              value={draft.afterCode}
              onChange={(next) =>
                setDraft((prev) => ({ ...prev, afterCode: next, removeMatch: false }))
              }
              language={draft.language}
              placeholder={t('astRules.afterPlaceholder')}
              ariaLabel={t('astRules.fieldAfterCode')}
              minHeight={48}
              onSubmitShortcut={onRunPreview}
            />
          )}
        </div>

        <div className="ce-ast-examples-box">
          <div className="ce-ast-examples-head">
            <div
              className="ce-ast-example-tabs"
              role="tablist"
              aria-label={t('astRules.testExamplesSection')}
              onKeyDown={(ev) => {
                if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
                  ev.preventDefault();
                  setExampleTab((prev) => (prev === 'invalid' ? 'valid' : 'invalid'));
                }
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={exampleTab === 'invalid'}
                className="ce-ast-example-tab"
                data-active={exampleTab === 'invalid'}
                onClick={() => setExampleTab('invalid')}
              >
                <span className="ce-ast-dot ce-ast-dot--invalid" aria-hidden="true" />
                <span>{t('astRules.invalidExamplesTitle')}</span>
                <span className="ce-ast-tab-count">{invalidCount}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={exampleTab === 'valid'}
                className="ce-ast-example-tab"
                data-active={exampleTab === 'valid'}
                onClick={() => setExampleTab('valid')}
              >
                <span className="ce-ast-dot ce-ast-dot--valid" aria-hidden="true" />
                <span>{t('astRules.validExamplesTitle')}</span>
                <span className="ce-ast-tab-count">{validCount}</span>
              </button>
            </div>
          </div>

          {exampleTab === 'invalid' ? (
            <AstCodeEditor
              value={draft.invalidExamplesText}
              onChange={(next) => setDraft((prev) => ({ ...prev, invalidExamplesText: next }))}
              language={draft.language}
              placeholder={t('astRules.beforePlaceholder')}
              ariaLabel={t('astRules.fieldInvalidExamples')}
              minHeight={96}
              onSubmitShortcut={onRunPreview}
            />
          ) : (
            <AstCodeEditor
              value={draft.validExamplesText}
              onChange={(next) => setDraft((prev) => ({ ...prev, validExamplesText: next }))}
              language={draft.language}
              placeholder={t('astRules.examplesPlaceholder')}
              ariaLabel={t('astRules.fieldValidExamples')}
              minHeight={96}
              onSubmitShortcut={onRunPreview}
            />
          )}
        </div>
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
            <Play size={18} aria-hidden="true" />
            <span>{t('astRules.previewEmptyHint')}</span>
          </div>
        ) : (
          <div className="ce-ast-preview-card">
            <div className="ce-ast-preview-head">
              <div className="ce-ast-preview-status">
                {previewResult.testPassed ? (
                  <CheckCircle2
                    size={15}
                    className="ce-ast-status-icon ce-ast-status-icon--pass"
                    aria-hidden="true"
                  />
                ) : (
                  <XCircle
                    size={15}
                    className="ce-ast-status-icon ce-ast-status-icon--fail"
                    aria-hidden="true"
                  />
                )}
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

            {isPreviewStale && (
              <div className="ce-ast-stale-banner" role="status">
                <span>{t('astRules.previewStaleHint')}</span>
                <button type="button" className="ce-ast-stale-refresh" onClick={onRunPreview}>
                  <RefreshCw size={11} aria-hidden="true" />
                  <span>{t('astRules.refreshPreview')}</span>
                </button>
              </div>
            )}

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

            {exampleResults.length > 0 && (
              <div className="ce-ast-output-card">
                <div className="ce-ast-output-card-head">
                  <span className="ce-ast-output-card-title">
                    {t('astRules.exampleRewriteTitle')}
                  </span>
                  <span className="ce-ast-badge">{exampleResults.length}</span>
                </div>
                <div className="ce-ast-example-results">
                  {exampleResults.map((item, idx) => {
                    const statusBadge = !item.matched
                      ? { cls: 'ce-ast-badge--error', text: t('astRules.exampleNotMatched') }
                      : item.after === null
                        ? { cls: '', text: t('astRules.exampleMatchedNoFix') }
                        : item.changed
                          ? { cls: 'ce-ast-badge--zero', text: t('astRules.exampleRewritten') }
                          : { cls: 'ce-ast-badge--warning', text: t('astRules.exampleUnchanged') };

                    return (
                      <div key={idx} className="ce-ast-example-result-item">
                        <div className="ce-ast-example-result-head">
                          <span className="ce-ast-example-index">#{idx + 1}</span>
                          <span className={`ce-ast-badge ${statusBadge.cls}`}>
                            {statusBadge.text}
                          </span>
                        </div>
                        <div className="ce-ast-diff-block ce-ast-diff-block--before">
                          <span className="ce-ast-diff-tag">Before</span>
                          <AstCodeBlock
                            code={item.before}
                            language={draft.language}
                            className="ce-ast-diff-code"
                          />
                        </div>
                        {item.matched && item.after !== null ? (
                          <>
                            <div className="ce-ast-diff-arrow" aria-hidden="true">
                              <ArrowDown size={11} />
                            </div>
                            <div className="ce-ast-diff-block ce-ast-diff-block--after">
                              <span className="ce-ast-diff-tag">After</span>
                              {item.after.trim() === '' ? (
                                <span className="ce-ast-diff-deleted">
                                  {t('astRules.exampleDeleted')}
                                </span>
                              ) : (
                                <AstCodeBlock
                                  code={item.after}
                                  language={draft.language}
                                  className="ce-ast-diff-code"
                                />
                              )}
                            </div>
                          </>
                        ) : item.matched ? (
                          <p className="ce-ast-diff-hint">{t('astRules.exampleNoFixHint')}</p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="ce-ast-output-card">
              <div className="ce-ast-output-card-head">
                <span className="ce-ast-output-card-title">{t('astRules.ruleYamlTitle')}</span>
                <span className="ce-ast-badge">YAML</span>
              </div>
              <AstCodeBlock
                code={previewResult.yaml}
                language="yaml"
                showLineNumbers
                className="ce-ast-yaml-preview"
              />
            </div>

            {testOutputLines.length > 0 && (
              <details
                className="ce-ast-output-card ce-ast-output-card--test"
                data-status={previewResult.testPassed ? 'pass' : 'fail'}
                open={!previewResult.testPassed}
              >
                <summary className="ce-ast-output-card-head ce-ast-output-card-summary">
                  <span className="ce-ast-output-card-title">{t('astRules.testOutputTitle')}</span>
                </summary>
                <pre className="ce-ast-test-output">
                  {testOutputLines.map((line, idx) => (
                    <span
                      key={idx}
                      className={`ce-ast-test-line ce-ast-test-line--${classifyTestOutputLine(line)}`}
                    >
                      {line || ' '}
                    </span>
                  ))}
                </pre>
              </details>
            )}

            {previewResult.sampleMatches.length > 0 && (
              <div className="ce-ast-output-card">
                <div className="ce-ast-output-card-head">
                  <span className="ce-ast-output-card-title">
                    {t('astRules.sampleMatchesLabel')}
                  </span>
                  <span className="ce-ast-badge">{previewResult.sampleMatches.length}</span>
                </div>
                <div className="ce-ast-samples-list">
                  {previewResult.sampleMatches.map((match, idx) => (
                    <div
                      key={`${match.filePath}:${match.line}:${idx}`}
                      className="ce-ast-sample-item"
                    >
                      <div className="ce-ast-sample-loc-row">
                        <span className="ce-ast-sample-file">{match.filePath}</span>
                        <span className="ce-ast-sample-line">:{match.line}</span>
                      </div>
                      <AstCodeBlock
                        code={match.snippet}
                        language={draft.language}
                        className="ce-ast-sample-code"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
