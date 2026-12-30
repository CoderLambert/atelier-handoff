/**
 * @file 接口文档视图的多语言请求代码示例区块组件。
 * @implementation 从 DocView.tsx 拆分的单一职责子组件，支持 cURL/JS/Python/Go/Java/Rust/PHP 切换及键盘左右/Home/End 导航。
 * @updated 2026-12-27T04:36:00-06:00
 */
import React, { useMemo, useRef } from 'react';
import { buildEndpointCodeSample, type CodeSampleLanguage } from '../../../shared/exporters.js';
import type { ApiEndpoint } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

const CODE_SAMPLE_LANGS: Array<{ id: CodeSampleLanguage; label: string; highlight: string }> = [
  { id: 'curl', label: 'cURL', highlight: 'bash' },
  { id: 'javascript', label: 'JavaScript', highlight: 'javascript' },
  { id: 'python', label: 'Python', highlight: 'python' },
  { id: 'go', label: 'Go', highlight: 'go' },
  { id: 'java', label: 'Java', highlight: 'java' },
  { id: 'rust', label: 'Rust', highlight: 'rust' },
  { id: 'php', label: 'PHP', highlight: 'php' },
];

interface DocCodeSamplesSectionProps {
  ep: ApiEndpoint;
  codeLang: CodeSampleLanguage;
  onChangeCodeLang: (lang: CodeSampleLanguage) => void;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function DocCodeSamplesSection({
  ep,
  codeLang,
  onChangeCodeLang,
  ui,
  t,
}: DocCodeSamplesSectionProps): React.ReactElement {
  const { CodeViewer } = ui;
  const codeTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const codeSampleText = useMemo(() => buildEndpointCodeSample(ep, codeLang), [ep, codeLang]);

  return (
    <section className="as-doc-section" aria-label={t('docCodeSamples')}>
      <div className="as-doc-sec-row">
        <h2 className="as-doc-h2">{t('docCodeSamples')}</h2>
        <div
          className="as-doc-code-tabs"
          role="tablist"
          aria-label={t('docCodeSamples')}
          onKeyDown={(e) => {
            const curIdx = CODE_SAMPLE_LANGS.findIndex((item) => item.id === codeLang);
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              const next = CODE_SAMPLE_LANGS[(curIdx + 1) % CODE_SAMPLE_LANGS.length];
              if (next) {
                onChangeCodeLang(next.id);
                codeTabRefs.current[next.id]?.focus();
              }
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              const prev =
                CODE_SAMPLE_LANGS[
                  (curIdx - 1 + CODE_SAMPLE_LANGS.length) % CODE_SAMPLE_LANGS.length
                ];
              if (prev) {
                onChangeCodeLang(prev.id);
                codeTabRefs.current[prev.id]?.focus();
              }
            } else if (e.key === 'Home') {
              e.preventDefault();
              const first = CODE_SAMPLE_LANGS[0];
              if (first) {
                onChangeCodeLang(first.id);
                codeTabRefs.current[first.id]?.focus();
              }
            } else if (e.key === 'End') {
              e.preventDefault();
              const last = CODE_SAMPLE_LANGS[CODE_SAMPLE_LANGS.length - 1];
              if (last) {
                onChangeCodeLang(last.id);
                codeTabRefs.current[last.id]?.focus();
              }
            }
          }}
        >
          {CODE_SAMPLE_LANGS.map((item) => {
            const active = codeLang === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  codeTabRefs.current[item.id] = el;
                }}
                id={`as-doc-code-tab-${ep.id}-${item.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`as-doc-code-panel-${ep.id}`}
                tabIndex={active ? 0 : -1}
                className="as-doc-code-tab"
                data-active={active}
                onClick={() => onChangeCodeLang(item.id)}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        id={`as-doc-code-panel-${ep.id}`}
        role="tabpanel"
        aria-labelledby={`as-doc-code-tab-${ep.id}-${codeLang}`}
        className="as-doc-card"
      >
        <div className="as-doc-schema-wrap">
          <CodeViewer
            code={codeSampleText}
            language={CODE_SAMPLE_LANGS.find((item) => item.id === codeLang)?.highlight ?? 'bash'}
            maxHeightClassName="max-h-80"
          />
        </div>
      </div>
    </section>
  );
}
