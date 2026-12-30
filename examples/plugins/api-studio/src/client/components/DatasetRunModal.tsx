/**
 * @file 渲染数据驱动批量测试（CSV / JSON 数据集）配置与预览弹窗。
 * @implementation 支持本地上传 .csv/.json 文件或直接粘贴测试数据，实时解析预览列与行数上限（100 行 / 512 KB），并触发 stream.runCollection 按行迭代运行集合。
 * @updated 2026-12-29T22:28:00-08:00
 */
import React, { useMemo, useRef, useState } from 'react';
import { Play, ShieldCheck, Upload, X } from 'lucide-react';
import {
  MAX_TEST_DATASET_BYTES,
  parseTestDataset,
  type ParsedTestDataset,
} from '../../shared/test-data.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController } from '../store.js';
import type { HostUiKit } from './ui-types.js';

interface DatasetRunModalProps {
  target: {
    collectionId: string;
    folderId?: string | null;
    collectionName: string;
    folderName?: string | null;
  };
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onClose: () => void;
}

export function DatasetRunModal({
  target,
  actions,
  ui,
  t,
  onClose,
}: DatasetRunModalProps): React.ReactElement {
  const { Button, Input, Badge } = ui;
  const [datasetName, setDatasetName] = useState('');
  const [rawText, setRawText] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsedResult = useMemo<{ data: ParsedTestDataset | null; error: string | null }>(() => {
    if (!rawText.trim()) return { data: null, error: null };
    try {
      return { data: parseTestDataset(rawText), error: null };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : String(err) };
    }
  }, [rawText]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);
    if (file.size > MAX_TEST_DATASET_BYTES) {
      setFileError(`File exceeds ${Math.round(MAX_TEST_DATASET_BYTES / 1024)} KB limit.`);
      return;
    }
    if (!datasetName.trim()) {
      setDatasetName(file.name.replace(/\.(csv|json)$/iu, ''));
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
      }
    };
    reader.onerror = () => {
      setFileError('Failed to read file.');
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleStartRun = () => {
    if (!parsedResult.data || parsedResult.data.rows.length === 0) return;
    void actions.runCollectionStream(target.collectionId, target.folderId ?? null, undefined, {
      datasetRows: parsedResult.data.rows,
      datasetName: datasetName.trim() || `${target.collectionName} Dataset`,
    });
  };

  return (
    <div
      role="presentation"
      className="as-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div
        className="as-modal as-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-label={t('datasetModalTitle')}
      >
        <div className="as-modal-header">
          <span>
            {t('datasetModalTitle')} · {target.collectionName}
            {target.folderName ? ` / ${target.folderName}` : ''}
          </span>
          <button type="button" className="as-icon-btn" onClick={onClose} aria-label={t('close')}>
            <X size={13} />
          </button>
        </div>

        <div
          className="as-modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <p className="as-endpoint-mock-hint">{t('datasetModalDesc')}</p>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 180 }}>
              <Input
                value={datasetName}
                placeholder={t('datasetNamePlaceholder')}
                aria-label={t('datasetNameLabel')}
                onChange={(e) => setDatasetName(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={12} aria-hidden="true" />
              <span>{t('datasetUploadBtn')}</span>
            </Button>
          </div>

          <ui.Textarea
            className="as-textarea font-mono"
            rows={8}
            value={rawText}
            placeholder={t('datasetPastePlaceholder')}
            onChange={(e) => {
              setFileError(null);
              setRawText(e.target.value);
            }}
            spellCheck={false}
          />

          {(fileError || parsedResult.error) && (
            <div className="as-diag-banner">{fileError || parsedResult.error}</div>
          )}

          {parsedResult.data && (
            <div className="as-dataset-preview">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Badge variant="default" className="as-tabular">
                  {parsedResult.data.format.toUpperCase()}
                </Badge>
                <Badge variant="secondary" className="as-tabular">
                  {t('datasetPreviewRows')}: {parsedResult.data.rows.length}
                </Badge>
                {parsedResult.data.truncated && (
                  <Badge variant="destructive">{t('datasetTruncatedNotice')}</Badge>
                )}
              </div>
              <div className="as-dataset-cols">
                {parsedResult.data.columns.map((col) => (
                  <code key={col} className="as-var-chip" data-resolved="true">
                    {`{{${col}}}`}
                  </code>
                ))}
              </div>
            </div>
          )}

          <div className="as-export-note">
            <ShieldCheck size={13} aria-hidden="true" />
            <span>{t('datasetSensitiveNote')}</span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              {t('close')}
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={!parsedResult.data || parsedResult.data.rows.length === 0}
              onClick={handleStartRun}
            >
              <Play size={12} aria-hidden="true" />
              <span>{t('datasetStartRun')}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
