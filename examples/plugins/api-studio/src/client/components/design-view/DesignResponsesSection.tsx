/**
 * @file 渲染 API Studio 设计视图的多状态码响应契约区块。
 * @implementation 从 DesignView 拆分出多状态码切换、新增/删除、Content-Type 与响应体 SchemaFieldEditor 编排，消除非空断言并降低主组件体量。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useEffect, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type {
  ApiEndpoint,
  DataModelIndexItem,
  EndpointResponseDoc,
} from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController } from '../../store.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import { SchemaFieldEditor } from './SchemaFieldEditor.js';
import { HostTooltip } from '../../host-tooltip.js';

const FALLBACK_RESPONSE: EndpointResponseDoc = {
  statusCode: '200',
  description: 'OK',
  contentType: 'application/json',
};

interface DesignResponsesSectionProps {
  endpointId: string;
  responses: EndpointResponseDoc[];
  updateDocMeta: (patch: Partial<NonNullable<ApiEndpoint['docMeta']>>) => void;
  updateActiveEndpoint: ApiStudioStoreController['actions']['updateActiveEndpoint'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  availableModels: DataModelIndexItem[];
  schemaRootDoc: Record<string, unknown> | undefined;
  onJumpToSchema: (name: string) => void;
}

export function DesignResponsesSection({
  endpointId,
  responses,
  updateDocMeta,
  updateActiveEndpoint,
  ui,
  t,
  availableModels,
  schemaRootDoc,
  onJumpToSchema,
}: DesignResponsesSectionProps): React.ReactElement {
  const { Button, Input } = ui;
  const [selectedStatus, setSelectedStatus] = useState<string>(responses[0]?.statusCode ?? '200');
  const [newStatusDraft, setNewStatusDraft] = useState('');
  const [addingStatus, setAddingStatus] = useState(false);

  useEffect(() => {
    if (!responses.some((r) => r.statusCode === selectedStatus)) {
      setSelectedStatus(responses[0]?.statusCode ?? '200');
    }
  }, [endpointId, responses, selectedStatus]);

  const activeResp =
    responses.find((r) => r.statusCode === selectedStatus) ?? responses[0] ?? FALLBACK_RESPONSE;

  const updateResponseEntry = (
    statusCode: string,
    updater: (r: EndpointResponseDoc) => EndpointResponseDoc,
  ) => {
    updateActiveEndpoint((cur) => {
      const existingList =
        cur.docMeta?.responses && cur.docMeta.responses.length > 0
          ? cur.docMeta.responses
          : responses;
      const nextList = existingList.map((r) => (r.statusCode === statusCode ? updater(r) : r));
      const updatedTarget = nextList.find((r) => r.statusCode === statusCode);
      const is2xx = /^2\d\d$/u.test(statusCode);
      const has200 = nextList.some((r) => r.statusCode === '200');
      const shouldSyncPrimary = is2xx && (statusCode === '200' || !has200);
      return {
        ...cur,
        ...(shouldSyncPrimary && updatedTarget?.schema
          ? { responseSchema: updatedTarget.schema }
          : {}),
        docMeta: {
          ...(cur.docMeta ?? {}),
          responses: nextList,
        },
      };
    });
  };

  const handleAddStatusCode = () => {
    const code = newStatusDraft.trim();
    if (!/^[1-5]\d\d$/u.test(code)) return;
    if (responses.some((r) => r.statusCode === code)) {
      setSelectedStatus(code);
      setAddingStatus(false);
      setNewStatusDraft('');
      return;
    }
    const nextList: EndpointResponseDoc[] = [
      ...responses,
      {
        statusCode: code,
        description: code.startsWith('2')
          ? 'Success'
          : code.startsWith('4')
            ? 'Client Error'
            : 'Error',
        contentType: 'application/json',
        schema: { type: 'object', properties: {} },
      },
    ];
    updateDocMeta({ responses: nextList });
    setSelectedStatus(code);
    setAddingStatus(false);
    setNewStatusDraft('');
  };

  const handleDeleteStatusCode = (code: string) => {
    if (responses.length <= 1) return;
    const nextList = responses.filter((r) => r.statusCode !== code);
    const fallback = nextList[0];
    if (!fallback) return;
    updateActiveEndpoint((cur) => {
      const curMeta = cur.docMeta ?? {};
      const nextPrimary2xx =
        nextList.find((r) => r.statusCode === '200') ??
        nextList.find((r) => /^2\d\d$/u.test(r.statusCode));
      return {
        ...cur,
        docMeta: { ...curMeta, responses: nextList },
        ...(nextPrimary2xx ? { responseSchema: nextPrimary2xx.schema } : {}),
      };
    });
    if (selectedStatus === code) {
      setSelectedStatus(fallback.statusCode);
    }
  };

  return (
    <section className="as-design-card" aria-label={t('designResponsesTitle')}>
      <div className="as-design-sec-head">
        <h3 className="as-design-h3">{t('designResponsesTitle')}</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {responses.map((resp) => (
            <span key={resp.statusCode} className="as-doc-resp-pill-wrap">
              <button
                type="button"
                className="as-doc-resp-pill"
                data-active={resp.statusCode === activeResp.statusCode}
                aria-pressed={resp.statusCode === activeResp.statusCode}
                onClick={() => setSelectedStatus(resp.statusCode)}
              >
                <span className="as-tabular">{resp.statusCode}</span>
              </button>
              {responses.length > 1 && (
                <HostTooltip content={`${t('delete')} ${resp.statusCode}`}>
                  <button
                    type="button"
                    className="as-doc-resp-del"
                    aria-label={`${t('delete')} ${resp.statusCode}`}
                    onClick={() => handleDeleteStatusCode(resp.statusCode)}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </HostTooltip>
              )}
            </span>
          ))}
          {addingStatus ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="text"
                className="as-design-mini-input font-mono"
                style={{ width: 64 }}
                aria-label={t('designAddStatus')}
                value={newStatusDraft}
                placeholder="201"
                spellCheck={false}
                autoFocus
                onChange={(e) => setNewStatusDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddStatusCode();
                  else if (e.key === 'Escape') setAddingStatus(false);
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label={t('designAddStatus')}
                onClick={handleAddStatusCode}
              >
                <Check size={11} aria-hidden="true" />
              </Button>
            </div>
          ) : (
            <Button type="button" variant="outline" size="xs" onClick={() => setAddingStatus(true)}>
              <Plus size={11} aria-hidden="true" />
              <span>{t('designAddStatus')}</span>
            </Button>
          )}
        </div>
      </div>

      <div className="as-design-resp-meta">
        <Input
          aria-label={t('designStatusDescPlaceholder')}
          value={activeResp.description ?? ''}
          placeholder={t('designStatusDescPlaceholder')}
          onChange={(e) =>
            updateResponseEntry(activeResp.statusCode, (r) => ({
              ...r,
              description: e.target.value,
            }))
          }
        />
        <StudioSelect
          size="sm"
          className="as-cselect--block font-mono"
          ariaLabel="Content-Type"
          value={activeResp.contentType || 'application/json'}
          options={Array.from(
            new Set([
              'application/json',
              'text/plain',
              'application/xml',
              'text/html',
              'text/event-stream',
              'application/octet-stream',
              ...(activeResp.contentType ? [activeResp.contentType] : []),
            ]),
          ).map((ct) => ({ value: ct, label: ct }))}
          onChange={(val) =>
            updateResponseEntry(activeResp.statusCode, (r) => ({
              ...r,
              contentType: val,
            }))
          }
        />
      </div>

      <SchemaFieldEditor
        schema={activeResp.schema}
        onChangeSchema={(next) =>
          updateResponseEntry(activeResp.statusCode, (r) => ({ ...r, schema: next }))
        }
        ui={ui}
        t={t}
        availableModels={availableModels}
        schemaRootDoc={schemaRootDoc}
        onJumpToSchema={onJumpToSchema}
      />
    </section>
  );
}
