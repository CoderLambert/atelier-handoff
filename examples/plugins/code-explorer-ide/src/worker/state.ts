/**
 * @file examples/plugins/code-explorer-ide/src/worker/state.ts
 * @implementation Code Explorer IDE Worker 共享桥接实例、流状态与 AI 修改文件跟踪状态。
 * @updated 2026-12-26
 */

import { createWorkerHostBridge } from '@atelier/plugin-sdk/worker';
import type { AiTouchedFileEntry } from './ai-activity-utils.js';

export interface StreamState {
  cancelled: boolean;
  sentBytes: number;
  ackedBytes: number;
  resume: (() => void) | null;
}

export interface GitStatusPayload {
  branch?: string;
  files?: Array<{
    indexStatus?: string;
    workingTreeStatus?: string;
    path?: string;
  }>;
  [key: string]: unknown;
}

export interface GitCommitPayload {
  oid?: string;
  summary?: string;
  author?: string;
  [key: string]: unknown;
}

export const bridge = createWorkerHostBridge({
  idPrefix: 'ce-hc',
  timeoutMs: 30_000,
  respectEnvTimeout: true,
});

export const activeStreams = new Map<string, StreamState>();
export const pendingAiToolPaths = new Map<string, string[][]>();

let recentToolCalls = 0;
let aiTouchedFiles: AiTouchedFileEntry[] = [];

export function getRecentToolCalls(): number {
  return recentToolCalls;
}

export function incrementRecentToolCalls(): number {
  return ++recentToolCalls;
}

export function getAiTouchedFiles(): AiTouchedFileEntry[] {
  return aiTouchedFiles;
}

export function setAiTouchedFiles(next: AiTouchedFileEntry[]): void {
  aiTouchedFiles = next;
}
