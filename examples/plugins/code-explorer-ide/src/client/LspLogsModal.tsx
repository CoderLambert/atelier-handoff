/**
 * @file 展示单个 LSP 实例内存环形日志（stderr / window/logMessage / window/showMessage）的按需排障弹窗。
 * @implementation 按需拉取 GET /api/projects/:id/lsp/logs，支持一键刷新与复制日志，采用等宽字体与 tabular-nums 时间戳。
 * @updated 2026-12-22T21:20:00-08:00
 */
import { useCallback, useEffect, useState } from 'react';
import type { LspLogEntry } from '@atelier/plugin-sdk';
import { usePluginI18n } from './i18n';
import { copyText, PLUGIN_ID } from './types';

export interface LspLogsModalProps {
  readonly serverId: string;
  readonly serverName: string;
  readonly fetchLogs: () => Promise<readonly LspLogEntry[]>;
  readonly onClose: () => void;
}

export function LspLogsModal({
  serverId,
  serverName,
  fetchLogs,
  onClose,
}: LspLogsModalProps) {
  const { t } = usePluginI18n();
  const [logs, setLogs] = useState<readonly LspLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchLogs();
      setLogs(next);
    } finally {
      setLoading(false);
    }
  }, [fetchLogs]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCopy = () => {
    const text = logs
      .map((entry) => `[${entry.timestamp}] [${entry.source}] ${entry.message}`)
      .join('\n');
    void copyText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div
      className="ce-modal-backdrop"
      data-plugin-id={PLUGIN_ID}
      role="presentation"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        className="ce-modal-dialog ce-modal-dialog--logs"
        role="dialog"
        aria-modal="true"
        aria-label={t('customLsp.logsTitle', { name: serverName })}
      >
        <div className="ce-modal-header">
          <div className="ce-modal-title-group">
            <h3 className="ce-modal-title">{t('customLsp.logsTitle', { name: serverName })}</h3>
            <span className="ce-ext-lang-tag">{serverId}</span>
          </div>
          <button
            type="button"
            className="ce-icon-btn"
            aria-label={t('extensions.cancel')}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="ce-modal-body">
          {loading && logs.length === 0 ? (
            <div className="ce-ext-empty">{t('customLsp.logsLoading')}</div>
          ) : logs.length === 0 ? (
            <div className="ce-ext-empty">{t('customLsp.logsEmpty')}</div>
          ) : (
            <div className="ce-lsp-logs-list" role="log" aria-live="polite">
              {logs.map((entry, idx) => (
                <div
                  key={`${entry.timestamp}-${idx}`}
                  className="ce-lsp-log-row"
                  data-source={entry.source}
                  data-level={entry.level ?? 'log'}
                >
                  <span className="ce-lsp-log-time ce-tabular-nums">
                    {entry.timestamp.slice(11, 19)}
                  </span>
                  <span className="ce-lsp-log-source">{entry.source}</span>
                  <span className="ce-lsp-log-msg">{entry.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="ce-modal-footer">
          <button
            type="button"
            className="ce-btn ce-btn-outline"
            disabled={loading}
            onClick={() => void load()}
          >
            {t('extensions.refresh')}
          </button>
          <div className="ce-modal-footer-right">
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              disabled={logs.length === 0}
              onClick={handleCopy}
            >
              {copied ? t('extensions.copied') : t('extensions.copy')}
            </button>
            <button type="button" className="ce-btn ce-btn-primary" onClick={onClose}>
              {t('editor.dismiss')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
