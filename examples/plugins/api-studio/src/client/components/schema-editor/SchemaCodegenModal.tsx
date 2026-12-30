/**
 * @file 渲染独立数据模型代码生成弹窗（TypeScript / Zod / JSON Schema）。
 * @implementation 支持键盘左右方向键切换语言标签、语法高亮预览与一键复制。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React, { useMemo, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Check, Copy, X } from 'lucide-react';
import {
  generateTypeScriptFromSchema,
  generateZodFromSchema,
} from '../../../shared/data-models.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

type CodegenLang = 'typescript' | 'zod' | 'json-schema';

interface SchemaCodegenModalProps {
  modelName: string;
  schema: Record<string, unknown>;
  schemaRootDoc: Record<string, unknown> | undefined;
  onClose: () => void;
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function SchemaCodegenModal({
  modelName,
  schema,
  schemaRootDoc,
  onClose,
  sdk,
  ui,
  t,
}: SchemaCodegenModalProps): React.ReactElement {
  const { Button, CodeViewer } = ui;
  const [codegenLang, setCodegenLang] = useState<CodegenLang>('typescript');
  const [copiedCode, setCopiedCode] = useState(false);

  const generatedCode = useMemo(() => {
    const cleanName = modelName.trim() || 'Model';
    if (codegenLang === 'typescript') {
      return generateTypeScriptFromSchema(cleanName, schema, schemaRootDoc);
    }
    if (codegenLang === 'zod') {
      return generateZodFromSchema(cleanName, schema, schemaRootDoc);
    }
    return JSON.stringify(schema, null, 2);
  }, [codegenLang, modelName, schema, schemaRootDoc]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      sdk.ui.toast({ message: 'Copy failed', tone: 'error' });
    }
  };

  return (
    <div
      className="as-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('schemaCodegenTitle')}
    >
      <div className="as-modal" style={{ width: 'min(720px, 94vw)' }}>
        <div className="as-modal-header">
          <h3 className="as-schema-modal-title">
            {t('schemaCodegenTitle')} — <span className="font-mono">{modelName}</span>
          </h3>
          <button type="button" className="as-icon-btn" aria-label={t('cancel')} onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div
          className="as-modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <div
              className="as-jtv-mode-group"
              role="tablist"
              aria-label={t('schemaCodegenTitle')}
              onKeyDown={(e) => {
                const order = ['typescript', 'zod', 'json-schema'] as const;
                const idx = order.indexOf(codegenLang);
                let nextIdx = -1;
                if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
                else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = order.length - 1;
                if (nextIdx >= 0) {
                  const nextLang = order[nextIdx];
                  if (!nextLang) return;
                  e.preventDefault();
                  setCodegenLang(nextLang);
                  setCopiedCode(false);
                  e.currentTarget
                    .querySelectorAll<HTMLButtonElement>('[role="tab"]')
                    [nextIdx]?.focus();
                }
              }}
            >
              {(['typescript', 'zod', 'json-schema'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  role="tab"
                  aria-selected={codegenLang === lang}
                  tabIndex={codegenLang === lang ? 0 : -1}
                  className="as-jtv-btn"
                  data-active={codegenLang === lang}
                  onClick={() => {
                    setCodegenLang(lang);
                    setCopiedCode(false);
                  }}
                >
                  {lang === 'typescript' ? 'TypeScript' : lang === 'zod' ? 'Zod' : 'JSON Schema'}
                </button>
              ))}
            </div>
            <Button type="button" variant="outline" size="xs" onClick={() => void handleCopyCode()}>
              {copiedCode ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Copy size={12} aria-hidden="true" />
              )}
              <span>{copiedCode ? 'Copied' : t('schemaCopyCode')}</span>
            </Button>
          </div>
          <div style={{ maxHeight: '420px', overflow: 'auto' }}>
            <CodeViewer
              code={generatedCode}
              language={codegenLang === 'json-schema' ? 'json' : 'typescript'}
            />
          </div>
        </div>
        <div className="as-schema-modal-footer">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t('cancel')}
          </Button>
        </div>
      </div>
    </div>
  );
}
