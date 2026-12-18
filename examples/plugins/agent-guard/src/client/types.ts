export type GuardMode = 'strict' | 'standard' | 'observe';

export type RuleSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface GuardRule {
  id: string;
  title: string;
  description: string;
  patternSummary: string;
  severity: RuleSeverity | string;
  strictOnly: boolean;
  enabled: boolean;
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

export interface AuditEntry {
  id: string;
  timestamp: string;
  type: 'tool_check' | 'tool_result' | string;
  status: 'blocked' | 'allowed' | string;
  observedMatch?: boolean;
  toolName: string;
  targetPreview?: string;
  ruleId: string | null;
  reason?: string;
  outcome?: string;
  mode?: GuardMode | string;
  runId?: string | null;
  sessionId?: string | null;
}

export interface PolicySnapshot {
  pluginId?: string;
  mode: GuardMode;
  rules: GuardRule[];
  customBlockedPaths: string[];
  stats: Partial<GuardStats>;
}

export interface AuditListResponse {
  mode: GuardMode;
  stats: Partial<GuardStats>;
  entries: AuditEntry[];
}

export interface AuditClearResponse {
  cleared: boolean;
  stats: Partial<GuardStats>;
}

export interface GuardStateSnapshot {
  mode: GuardMode;
  rules: GuardRule[];
  customBlockedPaths: string[];
  stats: GuardStats;
  auditEntries: AuditEntry[];
  loading: boolean;
  error: string;
}

export interface PersistedGuardPolicy {
  mode?: string;
  ruleStates?: Record<string, boolean>;
  customBlockedPaths?: unknown[];
}

export interface ModeMeta {
  label: string;
  shortLabel: string;
  description: string;
}

export const PLUGIN_ID = 'community.agent-guard';
export const STYLE_ATTR = 'data-atelier-plugin';
export const STORAGE_KEY = 'guard-policy';
export const MODE_ORDER: readonly GuardMode[] = ['standard', 'strict', 'observe'];
export const CONSOLE_MODE_ORDER: readonly GuardMode[] = ['strict', 'standard', 'observe'];

export const MODE_META: Record<GuardMode, ModeMeta> = {
  strict: {
    label: 'Strict',
    shortLabel: 'Strict',
    description:
      'Enforces all standard rules plus strict shell rules (blocks curl|sh pipes and chmod 777).',
  },
  standard: {
    label: 'Standard',
    shortLabel: 'Standard',
    description:
      'Blocks destructive deletes, git force pushes, hard resets, secret file writes, and custom protected paths.',
  },
  observe: {
    label: 'Observe',
    shortLabel: 'Observe',
    description:
      'Audit-only mode: allows all tool calls while logging what would have been blocked.',
  },
};

export function isGuardMode(value: unknown): value is GuardMode {
  return value === 'strict' || value === 'standard' || value === 'observe';
}

export function formatAuditTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return String(iso);
  }
}
