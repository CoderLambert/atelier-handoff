/**
 * @file 渲染轻量级单接口并发基准/压测弹窗（配置总请求数/并发度、展示 RPS、延迟分位数与状态码分布）。
 * @implementation 调用 Worker RPC `http.loadTest`（强制 200 请求 / 20 并发 / 30s 上限与 SSRF 校验，不污染环境与历史），以 KPI 卡片和状态码分布标签直观呈现基准结果。
 * @updated 2026-12-20T00:25:00-08:00
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Gauge, Loader2, Play, Square, X } from 'lucide-react';
import {
  MAX_LOAD_TEST_CONCURRENCY,
  MAX_LOAD_TEST_REQUESTS,
  type LoadTestSummary,
} from '../../shared/load-test.js';
import { redactUrl } from '../../shared/redaction.js';
import type { ApiEndpoint } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController } from '../store.js';
import type { HostUiKit } from './ui-types.js';

interface LoadTestModalProps {
  endpoint: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onClose: () => void;
}

export function LoadTestModal({
  endpoint,
  actions,
  ui,
  t,
  onClose,
}: LoadTestModalProps): React.ReactElement {
  const { Button } = ui;
  const [totalRequests, setTotalRequests] = useState(20);
  const [concurrency, setConcurrency] = useState(5);
  const [timeoutMs, setTimeoutMs] = useState(10_000);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<LoadTestSummary | null>(null);
  const mountedRef = useRef(true);
  const runningRef = useRef(false);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (runningRef.current) {
        void actionsRef.current.cancelLoadTest?.();
      }
    };
  }, []);

  const handleClose = useCallback(() => {
    if (runningRef.current) {
      runningRef.current = false;
      void actionsRef.current.cancelLoadTest?.();
    }
    onClose();
  }, [onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose]);

  const handleRun = async () => {
    runningRef.current = true;
    setRunning(true);
    setError(null);
    try {
      const res = await actions.runLoadTest({
        totalRequests,
        concurrency,
        timeoutMs,
      });
      if (mountedRef.current) setSummary(res);
    } catch (err) {
      if (mountedRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      runningRef.current = false;
      if (mountedRef.current) setRunning(false);
    }
  };

  const successRate =
    summary && summary.completed > 0
      ? Math.round((summary.successCount / summary.completed) * 1000) / 10
      : 0;

  return (
    <div
      role="presentation"
      className="as-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') handleClose();
      }}
    >
      <div
        className="as-modal as-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-label={t('loadTestModalTitle')}
      >
        <div className="as-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Gauge size={14} aria-hidden="true" />
            <span>{t('loadTestModalTitle')}</span>
          </div>
          <button
            type="button"
            className="as-icon-btn"
            onClick={handleClose}
            aria-label={t('close')}
          >
            <X size={13} />
          </button>
        </div>

        <div
          className="as-modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div className="as-endpoint-mock-url-row">
            <span className="as-method" data-method={endpoint.method}>
              {endpoint.method}
            </span>
            <code className="as-endpoint-mock-url">
              {summary?.url ?? (endpoint.url ? redactUrl(endpoint.url) : '—')}
            </code>
          </div>

          <p className="as-endpoint-mock-hint">{t('loadTestDesc')}</p>

          <div className="as-load-controls">
            <label className="as-load-field">
              <span>{t('loadTestTotalLabel')}</span>
              <input
                type="number"
                min={1}
                max={MAX_LOAD_TEST_REQUESTS}
                className="as-mock-num-input"
                value={totalRequests}
                disabled={running}
                onChange={(e) =>
                  setTotalRequests(
                    Math.max(1, Math.min(MAX_LOAD_TEST_REQUESTS, Number(e.target.value) || 1)),
                  )
                }
              />
            </label>
            <label className="as-load-field">
              <span>{t('loadTestConcurrencyLabel')}</span>
              <input
                type="number"
                min={1}
                max={MAX_LOAD_TEST_CONCURRENCY}
                className="as-mock-num-input"
                value={concurrency}
                disabled={running}
                onChange={(e) =>
                  setConcurrency(
                    Math.max(1, Math.min(MAX_LOAD_TEST_CONCURRENCY, Number(e.target.value) || 1)),
                  )
                }
              />
            </label>
            <label className="as-load-field">
              <span>{t('loadTestTimeoutLabel')}</span>
              <input
                type="number"
                min={500}
                max={30000}
                step={500}
                className="as-mock-num-input"
                value={timeoutMs}
                disabled={running}
                onChange={(e) =>
                  setTimeoutMs(Math.max(500, Math.min(30000, Number(e.target.value) || 5000)))
                }
              />
            </label>
            <div className="as-load-actions">
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={running || !endpoint.url.trim()}
                onClick={() => void handleRun()}
              >
                {running ? (
                  <Loader2 size={12} className="as-spin" aria-hidden="true" />
                ) : (
                  <Play size={12} aria-hidden="true" />
                )}
                <span>{running ? t('loadTestRunning') : t('loadTestStartBtn')}</span>
              </Button>
              {running && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void actions.cancelLoadTest?.()}
                >
                  <Square size={11} aria-hidden="true" />
                  <span>{t('loadTestStopBtn')}</span>
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="as-diag-banner" role="alert">
              {error}
            </div>
          )}

          {summary && (
            <div className="as-load-summary" aria-live="polite" aria-busy={running}>
              <div className="as-load-kpi-grid">
                <div className="as-load-kpi" data-tone="primary">
                  <span className="as-load-kpi-label">RPS</span>
                  <strong className="as-tabular">{summary.rps}</strong>
                </div>
                <div
                  className="as-load-kpi"
                  data-tone={
                    successRate >= 95 ? 'success' : successRate >= 80 ? 'warning' : 'danger'
                  }
                >
                  <span className="as-load-kpi-label">{t('loadTestSuccessRate')}</span>
                  <strong className="as-tabular">{successRate}%</strong>
                </div>
                <div className="as-load-kpi">
                  <span className="as-load-kpi-label">P50</span>
                  <strong className="as-tabular">{summary.p50Ms} ms</strong>
                </div>
                <div className="as-load-kpi">
                  <span className="as-load-kpi-label">P90</span>
                  <strong className="as-tabular">{summary.p90Ms} ms</strong>
                </div>
                <div className="as-load-kpi">
                  <span className="as-load-kpi-label">P95</span>
                  <strong className="as-tabular">{summary.p95Ms} ms</strong>
                </div>
                <div className="as-load-kpi">
                  <span className="as-load-kpi-label">P99</span>
                  <strong className="as-tabular">{summary.p99Ms} ms</strong>
                </div>
              </div>

              <div className="as-load-meta-row">
                <span className="as-tabular">
                  Min {summary.minMs}ms · Avg {summary.avgMs}ms · Max {summary.maxMs}ms · Total{' '}
                  {summary.totalDurationMs}ms ({summary.completed}/{summary.totalPlanned})
                </span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {Object.entries(summary.statusCounts).map(([code, count]) => (
                    <span
                      key={code}
                      className="as-load-status-chip"
                      data-ok={code.startsWith('2') ? 'true' : 'false'}
                    >
                      {code === 'ERR' ? 'ERR' : `HTTP ${code}`}: {count}
                    </span>
                  ))}
                </div>
              </div>

              {summary.sampleErrors.length > 0 && (
                <div className="as-diag-banner">
                  {summary.sampleErrors.map((e, i) => (
                    <div key={i}>{e}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="button" variant="outline" size="sm" onClick={handleClose}>
              {t('close')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
