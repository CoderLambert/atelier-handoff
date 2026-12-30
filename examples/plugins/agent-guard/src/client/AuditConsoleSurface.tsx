import type { ComponentType, FormEvent } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  AtelierHostSwitchProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import {
  Eye,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  CONSOLE_MODE_ORDER,
  formatAuditTime,
  MODE_META,
  PLUGIN_ID,
  type GuardMode,
  type GuardStateSnapshot,
} from './types';
import { HostTooltip } from './host-tooltip';

export interface AuditConsoleActions {
  refreshFromWorker: (projectId?: string | null) => Promise<void>;
  setMode: (nextMode: GuardMode, showToast?: boolean) => Promise<void>;
  toggleRule: (ruleId: string, enabled: boolean) => Promise<void>;
  setCustomPaths: (paths: string[]) => Promise<void>;
  clearAudit: () => Promise<void>;
}

interface AuditConsoleSurfaceProps extends PluginSurfaceRenderProps {
  sdk: AtelierHostSDK;
  snap: GuardStateSnapshot;
  actions: AuditConsoleActions;
}

type ConsoleTab = 'policy' | 'audit';
type AuditFilter = 'all' | 'blocked' | 'allowed';

export function ModeIcon({
  mode,
  size = 13,
  className,
}: {
  mode: GuardMode;
  size?: number;
  className?: string;
}) {
  if (mode === 'strict')
    return <ShieldAlert size={size} className={className} aria-hidden="true" />;
  if (mode === 'observe') return <Eye size={size} className={className} aria-hidden="true" />;
  return <ShieldCheck size={size} className={className} aria-hidden="true" />;
}

export function AuditConsoleSurface({ sdk, snap, actions, refreshSeq }: AuditConsoleSurfaceProps) {
  const [activeTab, setActiveTab] = useState<ConsoleTab>('policy');
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');
  const [newPath, setNewPath] = useState('');

  const HostButton = sdk.ui.components.Button as ComponentType<AtelierHostButtonProps>;
  const HostBadge = sdk.ui.components.Badge as ComponentType<AtelierHostBadgeProps>;
  const HostInput = sdk.ui.components.Input as ComponentType<AtelierHostInputProps>;
  const HostSwitch = sdk.ui.components.Switch as ComponentType<AtelierHostSwitchProps>;

  useEffect(() => {
    void actions.refreshFromWorker();
  }, [actions, refreshSeq]);

  const meta = MODE_META[snap.mode] ?? MODE_META.standard;

  const filteredAudit = useMemo(() => {
    if (auditFilter === 'blocked') {
      return snap.auditEntries.filter((entry) => entry.status === 'blocked');
    }
    if (auditFilter === 'allowed') {
      return snap.auditEntries.filter((entry) => entry.status === 'allowed');
    }
    return snap.auditEntries;
  }, [snap.auditEntries, auditFilter]);

  const blockedTotal = useMemo(
    () => snap.auditEntries.filter((entry) => entry.status === 'blocked').length,
    [snap.auditEntries],
  );
  const allowedTotal = useMemo(
    () => snap.auditEntries.filter((entry) => entry.status === 'allowed').length,
    [snap.auditEntries],
  );

  const handleAddPath = useCallback(
    (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      const trimmed = newPath.trim();
      if (!trimmed) return;
      if (snap.customBlockedPaths.includes(trimmed)) {
        setNewPath('');
        return;
      }
      void actions.setCustomPaths([...snap.customBlockedPaths, trimmed]);
      setNewPath('');
    },
    [actions, newPath, snap.customBlockedPaths],
  );

  const handleRemovePath = useCallback(
    (target: string) => {
      void actions.setCustomPaths(snap.customBlockedPaths.filter((p) => p !== target));
    },
    [actions, snap.customBlockedPaths],
  );

  const filterItems: ReadonlyArray<{ key: AuditFilter; label: string }> = [
    { key: 'all', label: `All (${snap.auditEntries.length})` },
    { key: 'blocked', label: `Blocked (${blockedTotal})` },
    { key: 'allowed', label: `Allowed (${allowedTotal})` },
  ];

  return (
    <div data-plugin-id={PLUGIN_ID} className="ag-console">
      <div className="ag-header">
        <div className="ag-header-left">
          <div className="ag-header-icon" data-mode={snap.mode}>
            <ModeIcon mode={snap.mode} size={16} />
          </div>
          <div>
            <div className="ag-header-title-row">
              <span className="ag-header-title">Agent Guard Console</span>
              <HostBadge
                variant="outline"
                className="ag-mode-badge"
                {...{ 'data-mode': snap.mode }}
              >
                {meta.label}
              </HostBadge>
            </div>
            <div className="ag-header-stats">
              {`${snap.stats.totalChecks} checked · ${snap.stats.blockedCount} blocked · ${snap.stats.allowedCount} allowed · ${snap.stats.runsCompleted} run(s)`}
            </div>
          </div>
        </div>

        <div className="ag-header-actions">
          <div className="ag-segmented">
            <button
              type="button"
              className="ag-seg-btn"
              data-active={activeTab === 'policy'}
              onClick={() => setActiveTab('policy')}
            >
              <Lock size={12} aria-hidden="true" />
              <span>Policy &amp; Rules</span>
            </button>
            <button
              type="button"
              className="ag-seg-btn"
              data-active={activeTab === 'audit'}
              onClick={() => setActiveTab('audit')}
            >
              <Terminal size={12} aria-hidden="true" />
              <span>Audit Log</span>
              {snap.auditEntries.length > 0 && (
                <span className="ag-count-pill" data-alert={blockedTotal > 0}>
                  {snap.auditEntries.length}
                </span>
              )}
            </button>
          </div>
          <HostButton
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Refresh from worker"
            aria-label="Refresh from worker"
            onClick={() => void actions.refreshFromWorker()}
          >
            <RefreshCw size={13} aria-hidden="true" />
          </HostButton>
        </div>
      </div>

      {snap.error && <div className="ag-error-banner">{snap.error}</div>}

      <div className="ag-body">
        {activeTab === 'policy' ? (
          <>
            <div className="ag-card">
              <div className="ag-mode-row">
                <div>
                  <div className="ag-section-title">Enforcement Mode</div>
                  <div className="ag-section-desc">{meta.description}</div>
                </div>
                <div className="ag-segmented">
                  {CONSOLE_MODE_ORDER.map((modeKey) => {
                    const m = MODE_META[modeKey];
                    const isCurrent = snap.mode === modeKey;
                    return (
                      <button
                        key={modeKey}
                        type="button"
                        className="ag-seg-btn"
                        data-active={isCurrent}
                        data-mode={modeKey}
                        onClick={() => void actions.setMode(modeKey, true)}
                      >
                        <ModeIcon mode={modeKey} size={12} />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="ag-rules-section">
              <div className="ag-rules-header">
                <span className="ag-eyebrow">Built-in Protection Rules</span>
                <span className="ag-rules-hint">Evaluated on fail-closed beforeToolCall hook</span>
              </div>
              <div className="ag-rules-grid">
                {snap.rules.map((rule) => {
                  const inactiveInMode = rule.strictOnly && snap.mode !== 'strict';
                  const severityKey =
                    rule.severity === 'critical' || rule.severity === 'high'
                      ? rule.severity
                      : 'medium';
                  return (
                    <div
                      key={rule.id}
                      className="ag-card ag-rule-card"
                      data-inactive={!rule.enabled || inactiveInMode}
                    >
                      <div className="ag-rule-top">
                        <div className="ag-rule-meta">
                          <div className="ag-rule-title-row">
                            <span className="ag-rule-title">{rule.title}</span>
                            <HostBadge
                              variant="secondary"
                              className="ag-severity-badge"
                              {...{ 'data-severity': severityKey }}
                            >
                              {rule.severity}
                            </HostBadge>
                            {rule.strictOnly && (
                              <HostBadge variant="outline">Strict only</HostBadge>
                            )}
                          </div>
                          <div className="ag-rule-desc">{rule.description}</div>
                        </div>
                        <HostSwitch
                          checked={Boolean(rule.enabled)}
                          aria-label={`Toggle ${rule.title}`}
                          onCheckedChange={(checked) => void actions.toggleRule(rule.id, checked)}
                        />
                      </div>
                      <div className="ag-rule-footer">
                        <span className="ag-rule-pattern">{rule.patternSummary}</span>
                        <span className="ag-rule-id">{rule.id}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="ag-card">
              <div>
                <div className="ag-section-title">Custom Protected Paths</div>
                <div className="ag-section-desc">
                  Add file paths, directory prefixes, or glob patterns (e.g. secrets/, *.prod.json,
                  infra/terraform.tfstate) to block writes and shell mutations.
                </div>
              </div>
              <form className="ag-path-form" onSubmit={handleAddPath}>
                <HostInput
                  type="text"
                  className="ag-path-input"
                  value={newPath}
                  aria-label="Custom protected path pattern"
                  onChange={(e) => setNewPath(e.target.value)}
                  placeholder="e.g. secrets/, *.prod.json, config/keys/*"
                />
                <HostButton type="submit" size="sm" disabled={!newPath.trim()}>
                  <Plus size={13} aria-hidden="true" />
                  <span>Add</span>
                </HostButton>
              </form>
              {snap.customBlockedPaths.length === 0 ? (
                <div className="ag-path-empty">No custom protected paths configured yet.</div>
              ) : (
                <div className="ag-path-list">
                  {snap.customBlockedPaths.map((pattern) => (
                    <span key={pattern} className="ag-path-tag">
                      <Lock size={11} aria-hidden="true" />
                      <span>{pattern}</span>
                      <HostTooltip content={`Remove ${pattern}`}>
                        <button
                          type="button"
                          className="ag-path-remove"
                          aria-label={`Remove ${pattern}`}
                          onClick={() => handleRemovePath(pattern)}
                        >
                          <X size={11} aria-hidden="true" />
                        </button>
                      </HostTooltip>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="ag-audit-section">
            <div className="ag-audit-toolbar">
              <div className="ag-segmented">
                {filterItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="ag-seg-btn"
                    data-active={auditFilter === item.key}
                    onClick={() => setAuditFilter(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <HostButton
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void actions.clearAudit()}
                disabled={snap.auditEntries.length === 0}
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>Clear Log</span>
              </HostButton>
            </div>

            <div className="ag-card ag-card-flush">
              {filteredAudit.length === 0 ? (
                <div className="ag-audit-empty">
                  {snap.auditEntries.length === 0
                    ? 'No tool calls audited yet. Events appear here in real time as agents run.'
                    : 'No audit entries match the selected filter.'}
                </div>
              ) : (
                <div className="ag-table-scroll">
                  <table className="ag-table">
                    <thead>
                      <tr>
                        <th className="ag-col-time">Time</th>
                        <th className="ag-col-tool">Tool</th>
                        <th>Rule / Reason</th>
                        <th className="ag-col-status">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAudit.map((entry) => {
                        const isBlocked = entry.status === 'blocked';
                        const isObservedMatch = !isBlocked && Boolean(entry.observedMatch);
                        const statusKey = isBlocked
                          ? 'blocked'
                          : isObservedMatch
                            ? 'observed'
                            : 'allowed';
                        const statusLabel = isBlocked
                          ? 'Blocked'
                          : isObservedMatch
                            ? 'Observed'
                            : 'Allowed';

                        return (
                          <tr key={entry.id}>
                            <td className="ag-cell-time">{formatAuditTime(entry.timestamp)}</td>
                            <td>
                              <div className="ag-tool-name">{entry.toolName}</div>
                              {entry.targetPreview && (
                                <HostTooltip content={entry.targetPreview}>
                                  <div className="ag-tool-preview">{entry.targetPreview}</div>
                                </HostTooltip>
                              )}
                            </td>
                            <td>
                              {entry.ruleId && (
                                <HostBadge variant="outline" className="ag-rule-chip">
                                  {entry.ruleId}
                                </HostBadge>
                              )}
                              <span className="ag-reason-text">{entry.reason || '—'}</span>
                            </td>
                            <td>
                              <HostBadge
                                variant="secondary"
                                className="ag-status-badge"
                                {...{ 'data-status': statusKey }}
                              >
                                {statusLabel}
                              </HostBadge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
