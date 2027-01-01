/**
 * @file 分派原生浏览器快照的通用无障碍树与 Gemini 固定字段观察。
 * @implementation 共用操作信号与当前标签定位，分别交给两个只读快照驱动。
 * @updated 2027-01-01T20:00:00+08:00
 */
import type { WebContents } from 'electron';
import type { DesktopBrowserCall } from '#shared/desktop/browser.js';
import {
  snapshotAccessibilityTree,
  type BrowserRefTarget,
  type CdpCommandSender,
} from './cdp-snapshot.mjs';
import { snapshotGeminiPage } from './gemini/observation.mjs';

type SnapshotArgs = Extract<DesktopBrowserCall, { name: 'browser_snapshot' }>['args'];

export async function snapshotCurrentPage(options: {
  wc: Pick<WebContents, 'getURL' | 'getTitle'>;
  send: CdpCommandSender;
  refs: Map<string, BrowserRefTarget>;
  revision: number;
  args?: SnapshotArgs;
  assertTabOwned: () => void;
  signal: AbortSignal;
}): Promise<{ text: string }> {
  const { args, wc, ...context } = options;
  if (args?.geminiTask) return snapshotGeminiPage({ ...context, getUrl: () => wc.getURL() });
  return snapshotAccessibilityTree({
    ...context,
    url: wc.getURL(),
    title: wc.getTitle(),
    rootRef: args?.rootRef,
    maxNodes: args?.maxNodes,
    find: args?.find,
  });
}
