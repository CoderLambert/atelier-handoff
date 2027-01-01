/**
 * @file 连接 Monaco 命令和工作区内唯一的诊断预览。
 * @implementation 单次交接持有原始目标和只读编辑器快照，拒绝并发覆盖，关闭后释放编辑器引用。
 * @updated 2027-01-01T03:20:00+08:00
 */
import type { DiagnosticHandoff } from '@shared/sessions/interop/diagnostic-handoff';

type Choice = Pick<DiagnosticHandoff, 'origin' | 'diagnostic' | 'snippet'>;
export interface DiagnosticPreview {
  eventId: string;
  projectId: string;
  sessionId?: string;
  filePath: string;
  documentVersion: number;
  markers: readonly Choice[];
  hash: Promise<string>;
  current(choice: Choice): boolean;
  subscribe(listener: () => void): () => void;
  focus(): void;
}
const listeners = new Set<() => void>();
let snapshot: DiagnosticPreview | null = null;
function publish(value: DiagnosticPreview | null) {
  snapshot = value;
  for (const listener of listeners) {
    try {
      listener();
    } catch (error) {
      console.warn('[diagnostic-preview]', error);
    }
  }
}
export function openDiagnostic(value: DiagnosticPreview) {
  if (!snapshot) publish(value);
}
export function closeDiagnostic(value: DiagnosticPreview) {
  if (snapshot === value) publish(null);
}
export function currentDiagnostic() {
  return snapshot;
}
export function subscribeDiagnostic(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
