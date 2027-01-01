/**
 * @file 定义云端 Web 会话启动、浏览器驱动调用与输入框检测共享类型。
 * @implementation 在运行时启动请求中区分同波次已确认的提示词与通用浏览器输入。
 * @updated 2027-01-02T02:45:04+08:00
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
  /** Candidate wave prompts and their tab IDs. Verify the live source before replacing a draft. */
  readonly wavePrefills?: ReadonlyMap<string, string>;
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
