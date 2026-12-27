/**
 * @file examples/plugins/agent-guard/src/worker/audit-store.ts
 * @implementation Agent Guard 运行时策略状态、审计日志队列与状态摘要格式化。
 * @updated 2026-12-26
 */

import { createWorkerHostBridge } from '@atelier/plugin-sdk/worker';
import { DEFAULT_RULES } from './rules';
import {
  MAX_AUDIT_ENTRIES,
  PLUGIN_ID,
  type AuditEntry,
  type GuardRule,
  type GuardState,
} from './types';

export const bridge = createWorkerHostBridge({ idPrefix: 'ag-hc' });

export const state: GuardState = {
  mode: 'standard',
  rules: DEFAULT_RULES.map((rule) => ({ ...rule })),
  customBlockedPaths: [],
  auditLog: [],
  stats: {
    totalChecks: 0,
    blockedCount: 0,
    allowedCount: 0,
    observedCount: 0,
    afterToolCount: 0,
    runsCompleted: 0,
    lastEventAt: null,
  },
};

let auditSeq = 0;

export function getRuleById(ruleId: string): GuardRule | null {
  return state.rules.find((r) => r.id === ruleId) ?? null;
}

export function getPolicySnapshot() {
  return {
    pluginId: PLUGIN_ID,
    mode: state.mode,
    rules: state.rules.map((r) => ({ ...r })),
    customBlockedPaths: [...state.customBlockedPaths],
    stats: { ...state.stats },
  };
}

export function emitGuardUpdated(reason: string): void {
  bridge.emitEvent('guard.updated', {
    reason,
    mode: state.mode,
    stats: { ...state.stats },
    latestAudit: state.auditLog[0] ?? null,
  });
}

export function pushAuditEntry(entry: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry {
  const record: AuditEntry = {
    id: `ag-${++auditSeq}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  state.auditLog.unshift(record);
  if (state.auditLog.length > MAX_AUDIT_ENTRIES) {
    state.auditLog.length = MAX_AUDIT_ENTRIES;
  }
  state.stats.lastEventAt = record.timestamp;
  return record;
}

export function formatGuardStatusDetail(): string {
  const activeRules = state.rules.filter(
    (r) => r.enabled && (!r.strictOnly || state.mode === 'strict'),
  );
  const lines = [
    `Mode: ${state.mode.toUpperCase()}`,
    `Active Rules (${activeRules.length}/${state.rules.length}): ${
      activeRules.length ? activeRules.map((r) => r.id).join(', ') : 'none'
    }`,
    `Custom Protected Paths (${state.customBlockedPaths.length}): ${
      state.customBlockedPaths.length ? state.customBlockedPaths.join(', ') : 'none'
    }`,
    `Audit Stats: ${state.stats.totalChecks} checked · ${state.stats.blockedCount} blocked · ${state.stats.allowedCount} allowed · ${state.stats.runsCompleted} run(s) completed`,
  ];
  const recentBlocked = state.auditLog.filter((e) => e.status === 'blocked').slice(0, 5);
  if (recentBlocked.length > 0) {
    lines.push('', 'Recent Blocked Events:');
    for (const item of recentBlocked) {
      lines.push(`- [${item.ruleId || 'policy'}] ${item.toolName}: ${item.reason}`);
    }
  }
  return lines.join('\n');
}

export function redactAuditText(raw: unknown, maxLen = 300): string {
  if (typeof raw !== 'string') return '';
  const text = raw
    .replace(/\b((?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]')
    .replace(
      /((?:x-api-key|x-auth-token|cookie|set-cookie|api[_-]?key|auth[_-]?token|access[_-]?token|refresh[_-]?token|client[_-]?secret|webhook[_-]?secret|private[_-]?key|token|secret|password|passwd)\s*[=:]\s*["']?)[^\s"'&;]{4,}/gi,
      '$1[REDACTED]',
    )
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b/g, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]');
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
}
