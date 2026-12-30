/**
 * @file 渲染从 JSON/JSONC 示例或 JSON Schema 生成/智能合并数据模型的弹窗。
 * @implementation 自动识别直接粘贴的 JSON Schema 与带注释的 JSONC 示例，并支持 smartMergeSchemas 增量合并。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React, { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { inferSchemaFromJsonc, smartMergeSchemas } from '../../../shared/data-models.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

interface SchemaGenerateModalProps {
  currentSchema: Record<string, unknown>;
  onApply: (nextSchema: Record<string, unknown>) => void;
  onClose: () => void;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function SchemaGenerateModal({
  currentSchema,
  onApply,
  onClose,
  ui,
  t,
}: SchemaGenerateModalProps): React.ReactElement {
  const { Button } = ui;
  const [genText, setGenText] = useState('');
  const [genSmartMerge, setGenSmartMerge] = useState(true);
  const [genError, setGenError] = useState<string | null>(null);

  const handleApplyGenerate = () => {
    const trimmed = genText.trim();
    if (!trimmed) {
      setGenError(t('schemaInvalidJson'));
      return;
    }
    try {
      let incoming: Record<string, unknown>;
      // Detect if user pasted a JSON Schema directly (has `$schema`, `properties`, or `type` string + schema keywords)
      let parsedDirect: unknown = null;
      try {
        parsedDirect = JSON.parse(trimmed);
      } catch {
        parsedDirect = null;
      }
      const isDirectSchema =
        parsedDirect &&
        typeof parsedDirect === 'object' &&
        !Array.isArray(parsedDirect) &&
        (typeof (parsedDirect as Record<string, unknown>).$schema === 'string' ||
          (typeof (parsedDirect as Record<string, unknown>).properties === 'object' &&
            (parsedDirect as Record<string, unknown>).type === 'object') ||
          Array.isArray((parsedDirect as Record<string, unknown>).allOf) ||
          Array.isArray((parsedDirect as Record<string, unknown>).oneOf) ||
          Array.isArray((parsedDirect as Record<string, unknown>).anyOf));

      if (isDirectSchema) {
        incoming = parsedDirect as Record<string, unknown>;
      } else {
        incoming = inferSchemaFromJsonc(trimmed);
      }

      const nextSchema = genSmartMerge ? smartMergeSchemas(currentSchema, incoming) : incoming;
      onApply(nextSchema);
      setGenError(null);
      setGenText('');
      onClose();
    } catch {
      setGenError(t('schemaInvalidJson'));
    }
  };

  return (
    <div
      className="as-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('schemaGenerateTitle')}
    >
      <div className="as-modal" style={{ width: 'min(640px, 92vw)' }}>
        <div className="as-modal-header">
          <h3 className="as-schema-modal-title">{t('schemaGenerateTitle')}</h3>
          <button type="button" className="as-icon-btn" aria-label={t('cancel')} onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div
          className="as-modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <p className="as-muted-note" style={{ margin: 0, fontSize: 12 }}>
            {t('schemaGenerateHint')}
          </p>
          <ui.Textarea
            className="as-textarea font-mono"
            rows={12}
            value={genText}
            spellCheck={false}
            placeholder={
              '{\n  // 用户唯一 ID\n  "id": 1001,\n  "email": "dev@example.com",\n  "roles": ["admin"]\n}'
            }
            onChange={(e) => {
              setGenText(e.target.value);
              setGenError(null);
            }}
          />
          <label className="as-cookie-flag-chk">
            <ui.Checkbox
              checked={genSmartMerge}
              onCheckedChange={(checked) => setGenSmartMerge(checked)}
            />
            <span>{t('schemaSmartMergeLabel')}</span>
          </label>
          {genError && (
            <div className="as-diag-banner" role="alert">
              {genError}
            </div>
          )}
        </div>
        <div className="as-schema-modal-footer">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="button" variant="default" size="sm" onClick={handleApplyGenerate}>
            <Sparkles size={12} aria-hidden="true" />
            <span>{t('schemaGenerateApply')}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
