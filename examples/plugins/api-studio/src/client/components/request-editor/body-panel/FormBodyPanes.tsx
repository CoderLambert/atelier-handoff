/**
 * @file 渲染 form-urlencoded、form-data（multipart）与 binary 请求体编辑子面板。
 * @implementation 复用文件读取回调完成 Base64 上传与大小校验，保持原有表单行与文件芯片交互。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import type { ApiEndpoint, FormDataFieldRow } from '../../../../shared/types.js';
import { HostTooltip } from '../../../host-tooltip.js';
import type { StudioMessageKey } from '../../../i18n.js';
import type { ApiStudioStoreController } from '../../../store.js';
import { StudioSelect } from '../../StudioSelect.js';
import type { HostUiKit } from '../../ui-types.js';

export type ReadFileAsBase64Fn = (
  file: File,
  onLoaded: (meta: {
    fileName: string;
    mimeType: string;
    base64Data: string;
    sizeBytes: number;
  }) => void,
) => void;

interface FormUrlEncodedBodyPaneProps {
  ep: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  makeRowId: (prefix: string) => string;
}

export function FormUrlEncodedBodyPane({
  ep,
  actions,
  ui,
  makeRowId,
}: FormUrlEncodedBodyPaneProps): React.ReactElement {
  const { Input } = ui;
  return (
    <div className="as-kv-grid">
      {(ep.body.formRows ?? []).map((row) => (
        <div key={row.id} className="as-kv-row">
          <ui.Checkbox
            checked={row.enabled}
            onCheckedChange={(checked) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  formRows: (cur.body.formRows ?? []).map((r) =>
                    r.id === row.id ? { ...r, enabled: checked } : r,
                  ),
                },
              }))
            }
          />
          <Input
            value={row.key}
            placeholder="Field"
            className="h-7 flex-1 text-xs"
            onChange={(e) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  formRows: (cur.body.formRows ?? []).map((r) =>
                    r.id === row.id ? { ...r, key: e.target.value } : r,
                  ),
                },
              }))
            }
          />
          <Input
            value={row.value}
            placeholder="Value"
            className="h-7 flex-1 text-xs"
            onChange={(e) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  formRows: (cur.body.formRows ?? []).map((r) =>
                    r.id === row.id ? { ...r, value: e.target.value } : r,
                  ),
                },
              }))
            }
          />
        </div>
      ))}
      <div>
        <button
          type="button"
          className="as-icon-btn"
          onClick={() =>
            actions.updateActiveEndpoint((cur) => ({
              ...cur,
              body: {
                ...cur.body,
                formRows: [
                  ...(cur.body.formRows ?? []),
                  { id: makeRowId('form'), key: '', value: '', enabled: true },
                ],
              },
            }))
          }
        >
          <Plus size={11} />
          <span>Add Field</span>
        </button>
      </div>
    </div>
  );
}

interface FormDataBodyPaneProps {
  ep: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  makeRowId: (prefix: string) => string;
  readFileAsBase64: ReadFileAsBase64Fn;
}

export function FormDataBodyPane({
  ep,
  actions,
  ui,
  t,
  makeRowId,
  readFileAsBase64,
}: FormDataBodyPaneProps): React.ReactElement {
  const { Input } = ui;
  return (
    <div className="as-formdata-wrap">
      {(ep.body.formDataRows ?? []).map((row) => (
        <div key={row.id} className="as-formdata-row">
          <ui.Checkbox
            checked={row.enabled}
            aria-label={`Enable ${row.key || 'field'}`}
            onCheckedChange={(checked) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                    r.id === row.id ? { ...r, enabled: checked } : r,
                  ),
                },
              }))
            }
          />
          <Input
            value={row.key}
            placeholder="Field"
            spellCheck={false}
            className="h-7 text-xs as-mono"
            onChange={(e) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                    r.id === row.id ? { ...r, key: e.target.value } : r,
                  ),
                },
              }))
            }
          />
          <StudioSelect
            size="xs"
            ariaLabel="Field Type"
            value={row.fieldType}
            options={[
              { value: 'text', label: t('formDataTypeText') },
              { value: 'file', label: t('formDataTypeFile') },
            ]}
            onChange={(val) => {
              const nextType = val === 'file' ? 'file' : 'text';
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                    r.id === row.id ? { ...r, fieldType: nextType } : r,
                  ),
                },
              }));
            }}
          />
          {row.fieldType === 'file' ? (
            <div className="as-file-picker-cell">
              <label className="as-file-pick-btn">
                <Upload size={11} aria-hidden="true" />
                <span>{row.fileName ? t('formDataReplaceFile') : t('formDataPickFile')}</span>
                <input
                  type="file"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    readFileAsBase64(file, (meta) => {
                      actions.updateActiveEndpoint((cur) => ({
                        ...cur,
                        body: {
                          ...cur.body,
                          formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                            r.id === row.id ? { ...r, ...meta } : r,
                          ),
                        },
                      }));
                    });
                  }}
                />
              </label>
              {row.fileName ? (
                <HostTooltip content={row.fileName}>
                  <span className="as-file-chip as-tabular">
                    {row.fileName} ({Math.max(1, Math.round((row.sizeBytes ?? 0) / 1024))} KB)
                  </span>
                </HostTooltip>
              ) : (
                <span className="as-muted-text" style={{ fontSize: 11 }}>
                  {t('formDataNoFile')}
                </span>
              )}
            </div>
          ) : (
            <Input
              value={row.value}
              placeholder="Value or {{var}}"
              spellCheck={false}
              className="h-7 text-xs"
              onChange={(e) =>
                actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  body: {
                    ...cur.body,
                    formDataRows: (cur.body.formDataRows ?? []).map((r) =>
                      r.id === row.id ? { ...r, value: e.target.value } : r,
                    ),
                  },
                }))
              }
            />
          )}
          <button
            type="button"
            className="as-icon-btn"
            aria-label="Remove field"
            onClick={() =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  formDataRows: (cur.body.formDataRows ?? []).filter((r) => r.id !== row.id),
                },
              }))
            }
          >
            <Trash2 size={11} aria-hidden="true" />
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          className="as-icon-btn"
          onClick={() =>
            actions.updateActiveEndpoint((cur) => {
              const newRow: FormDataFieldRow = {
                id: makeRowId('fd'),
                key: '',
                fieldType: 'text',
                value: '',
                enabled: true,
              };
              return {
                ...cur,
                body: {
                  ...cur.body,
                  formDataRows: [...(cur.body.formDataRows ?? []), newRow],
                },
              };
            })
          }
        >
          <Plus size={11} aria-hidden="true" />
          <span>{t('formDataAddField')}</span>
        </button>
      </div>
    </div>
  );
}

interface BinaryBodyPaneProps {
  ep: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  t: (key: StudioMessageKey) => string;
  readFileAsBase64: ReadFileAsBase64Fn;
}

export function BinaryBodyPane({
  ep,
  actions,
  t,
  readFileAsBase64,
}: BinaryBodyPaneProps): React.ReactElement {
  return (
    <div className="as-binary-upload-box">
      <div className="as-muted-text" style={{ fontSize: 12 }}>
        {t('binaryPickPrompt')}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <label className="as-file-pick-btn">
          <Upload size={12} aria-hidden="true" />
          <span>{ep.body.binary?.fileName ? t('formDataReplaceFile') : t('formDataPickFile')}</span>
          <input
            type="file"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              readFileAsBase64(file, (meta) => {
                actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  body: { ...cur.body, mode: 'binary', binary: meta },
                }));
              });
            }}
          />
        </label>
        {ep.body.binary?.fileName ? (
          <>
            <span className="as-file-chip as-tabular">
              {ep.body.binary.fileName} · {ep.body.binary.mimeType || 'application/octet-stream'} ·{' '}
              {Math.max(1, Math.round((ep.body.binary.sizeBytes ?? 0) / 1024))} KB
            </span>
            <button
              type="button"
              className="as-icon-btn"
              onClick={() =>
                actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  body: { ...cur.body, binary: undefined },
                }))
              }
            >
              {t('formDataClearFile')}
            </button>
          </>
        ) : (
          <span className="as-muted-text" style={{ fontSize: 11.5 }}>
            {t('formDataNoFile')}
          </span>
        )}
      </div>
    </div>
  );
}
