/**
 * @file examples/plugins/agent-guard/src/worker/rpc.ts
 * @implementation Agent Guard Worker RPC、斜杠命令、MCP 工具与生命周期钩子分发器。
 * @updated 2026-12-26
 */

import {
  emitGuardUpdated,
  formatGuardStatusDetail,
  getPolicySnapshot,
  getRuleById,
  pushAuditEntry,
  redactAuditText,
  state,
} from './audit-store';
import { evaluateToolCall, extractToolContext } from './rules';
import {
  isRecord,
  MAX_AUDIT_ENTRIES,
  MAX_CUSTOM_PATHS,
  PLUGIN_ID,
  VALID_MODES,
  type AuditEntry,
  type GuardMode,
} from './types';

export async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input = isRecord(params) ? params : {};

  switch (method) {
    case 'ping':
      return { ok: true, pluginId: PLUGIN_ID, mode: state.mode, stats: { ...state.stats } };

    case 'policy.get':
      return getPolicySnapshot();

    case 'policy.setMode': {
      const nextMode = typeof input.mode === 'string' ? input.mode.trim().toLowerCase() : '';
      if (!VALID_MODES.has(nextMode)) {
        throw new Error(`Invalid guard mode "${nextMode}". Expected strict, standard, or observe.`);
      }
      state.mode = nextMode as GuardMode;
      emitGuardUpdated('policy.setMode');
      return getPolicySnapshot();
    }

    case 'policy.toggleRule': {
      const ruleId = typeof input.ruleId === 'string' ? input.ruleId.trim() : '';
      const rule = getRuleById(ruleId);
      if (!rule) {
        throw new Error(`Unknown rule "${ruleId}".`);
      }
      rule.enabled = typeof input.enabled === 'boolean' ? input.enabled : !rule.enabled;
      emitGuardUpdated('policy.toggleRule');
      return getPolicySnapshot();
    }

    case 'policy.setCustomPaths': {
      const rawPaths = Array.isArray(input.paths) ? input.paths : [];
      const seen = new Set<string>();
      const cleaned: string[] = [];
      for (const item of rawPaths) {
        if (typeof item !== 'string') continue;
        const trimmed = item.trim();
        if (!trimmed || trimmed.length > 200 || seen.has(trimmed)) continue;
        seen.add(trimmed);
        cleaned.push(trimmed);
        if (cleaned.length >= MAX_CUSTOM_PATHS) break;
      }
      state.customBlockedPaths = cleaned;
      emitGuardUpdated('policy.setCustomPaths');
      return getPolicySnapshot();
    }

    case 'audit.list': {
      const filter = typeof input.filter === 'string' ? input.filter.toLowerCase() : 'all';
      const limit = Math.max(
        1,
        Math.min(MAX_AUDIT_ENTRIES, Number(input.limit) || MAX_AUDIT_ENTRIES),
      );
      let entries = state.auditLog;
      if (filter === 'blocked') {
        entries = entries.filter((e) => e.status === 'blocked');
      } else if (filter === 'allowed') {
        entries = entries.filter((e) => e.status === 'allowed');
      }
      return {
        mode: state.mode,
        stats: { ...state.stats },
        entries: entries.slice(0, limit),
      };
    }

    case 'audit.clear': {
      state.auditLog = [];
      state.stats.totalChecks = 0;
      state.stats.blockedCount = 0;
      state.stats.allowedCount = 0;
      state.stats.observedCount = 0;
      state.stats.afterToolCount = 0;
      emitGuardUpdated('audit.clear');
      return { cleared: true, stats: { ...state.stats } };
    }

    case 'commands.guardStatus': {
      const activeCount = state.rules.filter(
        (r) => r.enabled && (!r.strictOnly || state.mode === 'strict'),
      ).length;
      return {
        message: `Agent Guard: ${state.mode.toUpperCase()} · ${activeCount} active rule(s) · ${state.stats.blockedCount} blocked / ${state.stats.totalChecks} checked`,
        detail: formatGuardStatusDetail(),
      };
    }

    case 'tools.listAudit': {
      const rawFilter =
        typeof input.filter === 'string' ? input.filter.trim().toLowerCase() : 'all';
      const filter = rawFilter === 'blocked' || rawFilter === 'allowed' ? rawFilter : 'all';
      const limit = Math.max(1, Math.min(30, Math.trunc(Number(input.limit) || 10)));
      let matched = state.auditLog;
      if (filter === 'blocked') {
        matched = matched.filter((e) => e.status === 'blocked');
      } else if (filter === 'allowed') {
        matched = matched.filter((e) => e.status === 'allowed');
      }
      const entries = matched.slice(0, limit).map((entry) => ({
        ...entry,
        targetPreview: redactAuditText(entry.targetPreview, 300),
        reason: redactAuditText(entry.reason, 300),
      }));
      return {
        mode: state.mode,
        filter,
        totalMatched: matched.length,
        returned: entries.length,
        stats: { ...state.stats },
        entries,
      };
    }

    case 'tools.getPolicy': {
      const includeAudit = input.includeAudit !== false;
      const limit = Math.max(1, Math.min(50, Number(input.limit) || 15));
      const snapshot = getPolicySnapshot();
      const redactEntry = (entry: AuditEntry) => ({
        ...entry,
        targetPreview: redactAuditText(entry.targetPreview, 300),
        reason: redactAuditText(entry.reason, 300),
      });
      const blockedEvents = state.auditLog
        .filter((e) => e.status === 'blocked')
        .slice(0, limit)
        .map(redactEntry);
      return {
        ...snapshot,
        recentBlocked: includeAudit ? blockedEvents : [],
        recentAudit: includeAudit ? state.auditLog.slice(0, limit).map(redactEntry) : [],
      };
    }

    case 'hooks.beforeToolCall': {
      const ctx = extractToolContext(input.toolName, input.toolInput);
      state.stats.totalChecks += 1;

      if (state.mode === 'observe') {
        const wouldMatch = evaluateToolCall(ctx, state);
        state.stats.allowedCount += 1;
        state.stats.observedCount += 1;
        pushAuditEntry({
          type: 'tool_check',
          status: 'allowed',
          observedMatch: Boolean(wouldMatch),
          toolName: ctx.toolName,
          targetPreview: ctx.targetPreview,
          ruleId: wouldMatch ? wouldMatch.ruleId : null,
          reason: wouldMatch
            ? `[Observe only] Would have blocked: ${wouldMatch.explanation}`
            : 'Allowed (Observe mode)',
          mode: state.mode,
          runId: typeof input.runId === 'string' ? input.runId : null,
          sessionId: typeof input.sessionId === 'string' ? input.sessionId : null,
        });
        emitGuardUpdated('hooks.beforeToolCall');
        return { action: 'allow' };
      }

      const violation = evaluateToolCall(ctx, state);
      if (violation) {
        state.stats.blockedCount += 1;
        const formattedReason = `[Agent Guard: ${violation.ruleId}] ${violation.explanation}`;
        pushAuditEntry({
          type: 'tool_check',
          status: 'blocked',
          toolName: ctx.toolName,
          targetPreview: ctx.targetPreview,
          ruleId: violation.ruleId,
          reason: formattedReason,
          mode: state.mode,
          runId: typeof input.runId === 'string' ? input.runId : null,
          sessionId: typeof input.sessionId === 'string' ? input.sessionId : null,
        });
        emitGuardUpdated('hooks.beforeToolCall');
        return { action: 'deny', reason: formattedReason };
      }

      state.stats.allowedCount += 1;
      pushAuditEntry({
        type: 'tool_check',
        status: 'allowed',
        toolName: ctx.toolName,
        targetPreview: ctx.targetPreview,
        ruleId: null,
        reason: 'Passed security checks',
        mode: state.mode,
        runId: typeof input.runId === 'string' ? input.runId : null,
        sessionId: typeof input.sessionId === 'string' ? input.sessionId : null,
      });
      emitGuardUpdated('hooks.beforeToolCall');
      return { action: 'allow' };
    }

    case 'hooks.afterToolCall': {
      state.stats.afterToolCount += 1;
      const toolName = typeof input.toolName === 'string' ? input.toolName : 'unknown';
      const runId = typeof input.runId === 'string' ? input.runId : null;
      const outcome =
        input.ok === true ? 'ok' : input.ok === false ? 'error' : String(input.ok ?? 'unknown');

      const existing = state.auditLog.find(
        (entry) =>
          entry.type === 'tool_check' &&
          entry.status === 'allowed' &&
          entry.toolName === toolName &&
          entry.outcome === undefined &&
          (!runId || entry.runId === runId),
      );
      if (existing) {
        existing.outcome = outcome;
      } else {
        pushAuditEntry({
          type: 'tool_result',
          status: 'allowed',
          toolName,
          targetPreview:
            typeof input.outputPreview === 'string' ? input.outputPreview.slice(0, 140) : '',
          ruleId: null,
          reason: `Tool completed (${outcome})`,
          outcome,
          mode: state.mode,
          runId,
          sessionId: typeof input.sessionId === 'string' ? input.sessionId : null,
        });
      }
      state.stats.lastEventAt = new Date().toISOString();
      emitGuardUpdated('hooks.afterToolCall');
      return { recorded: true, afterToolCount: state.stats.afterToolCount };
    }

    case 'hooks.onRunCompleted': {
      state.stats.runsCompleted += 1;
      state.stats.lastEventAt = new Date().toISOString();
      emitGuardUpdated('hooks.onRunCompleted');
      return {
        recorded: true,
        runsCompleted: state.stats.runsCompleted,
        status: typeof input.status === 'string' ? input.status : 'completed',
      };
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}
