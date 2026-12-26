/**
 * @file 定义云端 Web 会话启动、浏览器驱动调用与输入框检测共享类型。
 * @implementation 供 snapshot-parser、mode-switcher、launch-single、launch-batch 与外部编排模块共享强类型契约。
 * @updated 2026-12-26T13:32:00Z
 */
import type { DesktopBrowserToolName } from '#shared/desktop/browser.js';
import type { CloudSessionProvider } from './providers.js';

export type CloudSessionLaunchMode = 'prefill' | 'auto-send';
export type CloudSessionKind = 'task' | 'chat';

export type CloudSessionLaunchStatus =
  'prefilled' | 'sent' | 'needs_human_auth' | 'fallback_clipboard' | 'failed';

export interface CloudSessionDriverCall {
  readonly name: DesktopBrowserToolName;
  readonly tabId?: string;
  readonly args: Record<string, unknown>;
}

export interface CloudSessionBrowserDriver {
  invoke(
    call: CloudSessionDriverCall,
    signal?: AbortSignal,
  ): Promise<{ text?: string; png?: string }>;
}

export interface LaunchCloudSessionRequest {
  readonly branchName: string;
  readonly promptText: string;
  readonly provider: CloudSessionProvider;
  readonly entryUrl?: string;
  readonly sessionKind?: CloudSessionKind;
  readonly mode?: CloudSessionLaunchMode;
  readonly activate?: boolean;
  readonly maxInputAttempts?: number;
  readonly maxSessionUrlAttempts?: number;
  readonly pollIntervalMs?: number;
  readonly signal?: AbortSignal;
}

export interface LaunchCloudSessionResult {
  readonly branchName: string;
  readonly providerId: string;
  readonly status: CloudSessionLaunchStatus;
  readonly tabId?: string;
  readonly currentUrl?: string;
  readonly sessionUrl?: string;
  readonly promptText: string;
  readonly message: string;
}

export interface LaunchCloudSessionBatchOptions {
  readonly staggerMs?: number;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly signal?: AbortSignal;
}

export type EditablePromptState = 'already_present' | 'empty' | 'has_other_text';

export interface EditablePromptInspection {
  readonly state: EditablePromptState;
  readonly refreshedRef?: string;
}
