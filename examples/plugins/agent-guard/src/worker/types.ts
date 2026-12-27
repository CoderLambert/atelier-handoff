/**
 * @file examples/plugins/agent-guard/src/worker/types.ts
 * @implementation Agent Guard Worker 核心类型定义与策略常量。
 * @updated 2026-12-26
 */

export type GuardMode = 'strict' | 'standard' | 'observe';
export type RuleSeverity = 'critical' | 'high' | 'medium';

export interface GuardRule {
  id: string;
  title: string;
  description: string;
  patternSummary: string;
  severity: RuleSeverity;
  strictOnly: boolean;
  enabled: boolean;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  type: 'tool_check' | 'tool_result';
  status: 'allowed' | 'blocked';
  observedMatch?: boolean;
  toolName: string;
  targetPreview: string;
  ruleId: string | null;
  reason: string;
  outcome?: string;
  mode: GuardMode;
  runId: string | null;
  sessionId: string | null;
}

export interface GuardStats {
  totalChecks: number;
  blockedCount: number;
  allowedCount: number;
  observedCount: number;
  afterToolCount: number;
  runsCompleted: number;
  lastEventAt: string | null;
}

export interface ToolContext {
  toolName: string;
  commands: string[];
  commandText: string;
  paths: string[];
  rawInput: string;
  isShellTool: boolean;
  isWriteTool: boolean;
  isReadOnlyTool: boolean;
  targetPreview: string;
}

export interface RuleViolation {
  ruleId: string;
  explanation: string;
}

export interface GuardState {
  mode: GuardMode;
  rules: GuardRule[];
  customBlockedPaths: string[];
  auditLog: AuditEntry[];
  stats: GuardStats;
}

export const PLUGIN_ID = 'community.agent-guard';
export const VALID_MODES = new Set<string>(['strict', 'standard', 'observe']);
export const MAX_AUDIT_ENTRIES = 200;
export const MAX_CUSTOM_PATHS = 100;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
