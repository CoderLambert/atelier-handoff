import { readFileSync } from 'node:fs';

export function applySessionDeletion(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0024-session-deletion.sql', import.meta.url), 'utf8'));
}
