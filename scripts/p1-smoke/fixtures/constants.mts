/**
 * @file 定义安装验收离线夹具的共享常量与类型。
 * @implementation 集中维护回环模型、队列、实时插入、文档读取、内置浏览器与自动化 MCP 夹具所需的标识符、提示词、期望输出及证据接口。
 * @updated 2026-12-29T21:13:00-06:00
 */
import type { AutomaticFixtureEvidence, BrowserFixtureEvidence } from '../contracts.mjs';

export const model = 'sdk-offline-fixture';
export const alternateModel = 'sdk-offline-alternate';
export const prompt = 'Complete the installed acceptance fixture and save its offline receipt.';
export const answer = 'INSTALLED_SDK_LOOPBACK_COMPLETED';
export const receiptName = 'installed-offline-receipt.md';
export const receipt = '# Installed acceptance\nLoopback SDK fixture completed.\n';
export const toolUseId = 'toolu_installed_acceptance';
export const queuePrompts = [
  'Queue fixture first turn.',
  'Queue fixture second turn.',
  'Queue fixture third turn.',
] as const;
export const queueAnswers = [
  'INSTALLED_QUEUE_FIRST',
  'INSTALLED_QUEUE_SECOND',
  'INSTALLED_QUEUE_THIRD',
] as const;
export const queueWithdrawn = 'Queue fixture withdrawn turn.';
export const liveInitial = 'Hold this actively streaming reply for immediate insertion.';
export const liveInserted = 'Read this inserted steering message immediately.';
export const liveAnswer = 'INSTALLED_LIVE_INPUT_COMPLETED';
export const documentPrompt =
  'Inspect the selected large workbook Target sheet and return its last record.';
export const documentAnswer = 'INSTALLED_ATTACHMENT_READ_COMPLETED';
export const documentReadId = 'toolu_installed_document_read';

export const browserReadPrompt = 'Observe the installed native browser fixture in read-only mode.';
export const browserEditPrompt =
  'Observe the browser again after handoff, approve one click, and save its PNG.';
export const browserReadAnswer = 'INSTALLED_NATIVE_BROWSER_OBSERVED';
export const browserEditAnswer = 'INSTALLED_NATIVE_BROWSER_COMPLETED';
export const browserTitle = 'Installed Agent browser fixture';
export const browserClickLabel = 'Apply native browser fixture';
export const browserManualValue = 'installed-browser-manual-handoff';
export const automaticPrompt =
  'Complete the isolated automatic fixture: click the native page, write its local receipt, and call the local approval MCP.';
export const automaticAnswer = 'INSTALLED_AUTOMATIC_TOOLS_COMPLETED';
export const automaticFollowupPrompt = 'Verify the saved automatic session mode on this follow-up.';
export const automaticFollowupAnswer = 'INSTALLED_SESSION_AUTOMATION_PERSISTED';
export const chatLinkLabel = '查看本地测试网页';
export const chatLinkPath = '/browser-chat-link';
export const browserDownloadLabel = '附件4.苏州市2026年市属事业单位公开招聘咨询电话一览表';
export const browserDownloadName = `${browserDownloadLabel}.xls`;
export const browserDownloadPath = '/downloads/346049a64aa44dcda7e6e2ebd9cb7cad.xls';
// BIFF2 workbook with a representative result row.
export const browserDownloadBody = Buffer.from(
  'CQAEAAIAEAAeAAgAB0dlbmVyYWxDAAQAAAAAAAQAEgAAAAAAAAAACkRlcGFydG1lbnQEABIAAAABAAAAAApBcHBsaWNhbnRzBAATAAEAAAAAAAALU3V6aG91IGpvYnMCAAkAAQABAAAAACoACgAAAA==',
  'base64',
);
export const automaticToolCount = 17;
export const automaticReceiptName = 'installed-automatic-receipt.txt';
export const automaticReceipt = 'Installed automatic browser, file, and MCP fixture completed.\n';
export const automaticMcpName = 'installed-auto-fixture';
export const automaticMcpTool = 'fixture_approval';
export const automaticMcpResult = 'INSTALLED_AUTOMATIC_MCP_EFFECT';
export const automaticToolIds = {
  navigate: 'toolu_installed_auto_navigate',
  snapshot: 'toolu_installed_auto_snapshot',
  click: 'toolu_installed_auto_click',
  confirmation: 'toolu_installed_auto_confirmation',
  write: 'toolu_installed_auto_write',
  mcp: 'toolu_installed_auto_mcp',
} as const;
export const browserToolIds = {
  navigate: 'toolu_installed_browser_navigate',
  stalledNavigation: 'toolu_installed_browser_stalled_navigation',
  initialSnapshot: 'toolu_installed_browser_initial_snapshot',
  refreshedSnapshot: 'toolu_installed_browser_refreshed_snapshot',
  click: 'toolu_installed_browser_click',
  confirmation: 'toolu_installed_browser_confirmation',
  screenshot: 'toolu_installed_browser_screenshot',
} as const;

export interface FixtureEvidence {
  healthMode: 'offline' | 'online';
  gatewayStopped: boolean;
  requests: number;
  toolResultReturned: boolean;
  pdfRequests: number;
  browserDownloadRequests: number;
  queueRequests: string[];
  liveRequests: string[];
  documentRequests: number;
  nativeBrowser: BrowserFixtureEvidence;
  automatic: AutomaticFixtureEvidence;
  errors: string[];
}

export interface Fixtures {
  evidence: FixtureEvidence;
  gatewayUrl: string;
  siteUrl: string;
  releaseQueueFirst(): void;
  disconnectGateway(): Promise<void>;
  close(): Promise<void>;
}
