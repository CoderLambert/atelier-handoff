/**
 * @file 定义云端 Web 会话启动、浏览器驱动调用与输入框检测共享类型。
 * @implementation 约束本批草稿来源和按完整正文选择待恢复任务的运行时回调。支持同页重试。
 * @updated 2027-01-02T14:50:23+08:00
 */
import type {
  DesktopBrowserSnapshotFind,
  DesktopBrowserToolName,
} from '#shared/desktop/browser.js';

export interface CloudSessionProvider {
  readonly id: string;
  readonly displayName: string;
  readonly entryUrl: string;
  readonly writeOrigins: readonly string[];
  readonly navigationOrigins: readonly string[];
  readonly taskModeFindQueries?: readonly DesktopBrowserSnapshotFind[];
  readonly taskModeInputPatterns?: readonly RegExp[];
  readonly taskModeHeadingPatterns?: readonly RegExp[];
  readonly chatModeInputPatterns?: readonly RegExp[];
  readonly inputFindQueries: readonly DesktopBrowserSnapshotFind[];
  readonly sendButtonFindQueries: readonly DesktopBrowserSnapshotFind[];
  readonly stopButtonFindQueries?: readonly DesktopBrowserSnapshotFind[];
  readonly submitViaEnterFallback: boolean;
  isAuthWallUrl(url: string): boolean;
  extractSessionUrl(url: string): string | undefined;
}

export type CloudSessionLaunchMode = 'prefill' | 'auto-send';
export type CloudSessionKind = 'task' | 'chat';

export type CloudSessionLaunchStatus =
  | 'prefilled'
  | 'sent'
  | 'needs_human_auth'
  | 'fallback_clipboard'
  | 'failed';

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
  readonly retryTabId?: string;
  readonly waitForPrefillRetry?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Batch-local draft sources, recorded after text readback and rechecked before replacement. */
  readonly wavePrefills?: Map<string, string>;
  readonly selectRestoredPrefill?: (text: string) => string | undefined;
  readonly onGeminiSubmitting?: (tabId: string, checkpoint: GeminiSubmissionCheckpoint) => void;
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
  readonly submissionUnconfirmed?: true;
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

export interface GeminiSubmissionCheckpoint {
  readonly expectedUrl: string;
  readonly mode: 'task' | 'chat';
  readonly promptText: string;
  readonly userCount: number;
  readonly replyCount: number;
}
