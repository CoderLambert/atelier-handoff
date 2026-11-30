import { sessionKeys } from '@/use-query/sessions/keys';

export const keys = {
  bootstrap: ['bootstrap'] as const,
  sessions: ['sessions'] as const,
  snapshot: sessionKeys.snapshot,
  runs: ['runs'] as const,
  artifacts: ['artifacts'] as const,
  trace: ['trace'] as const,
  schedules: ['schedules'] as const,
};
