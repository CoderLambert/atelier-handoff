/**
 * @file 按已确认的模式和线程提交 Gemini 提示词，并提供只读提交核对。
 * @implementation 按完整正文识别本批待恢复任务，保留来源核对、提及菜单处理和提交保护。聚焦已核对的提及草稿。按等待阶段共享三次退避预算。
 * @updated 2027-01-02T14:50:23+08:00
 */
import { z } from 'zod';
import {
  geminiObservationSchema,
  geminiWebOrigin,
  type GeminiObservation,
} from '#shared/desktop/gemini-observation.js';
import { AppError } from '#shared/errors.js';
import { sleepAbortable } from '#shared/utils/async.js';
import { geminiWebProvider } from './providers.js';
import { parseOpenTabResult, parseSnapshotUrl } from './snapshot-parser.js';
import type { CloudSessionBrowserDriver, GeminiSubmissionCheckpoint } from './types.js';

const tabIdSchema = z.uuid();
const appPath = /^((?:\/u\/[0-9]+)?\/app)(?:\/([\w-]{4,}))?\/?$/u;

export function resolveGeminiPage(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    const path = appPath.exec(url.pathname);
    if (
      url.origin !== geminiWebOrigin ||
      url.username ||
      url.password ||
      url.searchParams.has('authuser') ||
      !path?.[1]
    )
      return;
    const entryUrl = geminiWebOrigin + path[1];
    return { entryUrl, sessionUrl: path[2] ? `${entryUrl}/${path[2]}` : undefined };
  } catch {
    return undefined;
  }
}

export class GeminiTurnError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export function geminiFailureReason(error: unknown): string {
  if (error instanceof GeminiTurnError) return error.reason;
  if (error instanceof AppError && error.code === 'PLUGIN_DISABLED') return 'browser_unavailable';
  const message = error instanceof Error ? error.message : '';
  if (message === 'GEMINI_VERIFICATION_REQUIRED') return 'verification_required';
  if (message === 'Gemini 启动页面已变化。') return 'page_changed';
  if (/浏览器由用户控制|controlled by (?:the )?user/i.test(message)) return 'human_controlled';
  if (message === '该浏览器标签正在处理上一条操作，请稍后重试。') return 'page_busy';
  if (
    /标签页已关闭|标签页不存在|该标签不属于当前项目|tab (?:is )?(?:closed|not found)/i.test(message)
  )
    return 'tab_detached';
  return 'browser_unavailable';
}

type GeminiMode = 'task' | 'chat';

export interface GeminiTab {
  driver: CloudSessionBrowserDriver;
  tabId: string;
  signal: AbortSignal;
}

export async function openGeminiPage(options: {
  driver: CloudSessionBrowserDriver;
  url: string;
  activate: boolean;
  signal: AbortSignal;
  onTab: (tabId: string) => void;
  replacementOf?: string;
}): Promise<GeminiTab> {
  const { driver, url, signal } = options;
  const expected = resolveGeminiPage(url);
  if (!expected) throw new GeminiTurnError('page_changed');
  const restore = !options.activate && Boolean(expected.sessionUrl);
  const opened = await driver.invoke(
    {
      name: 'browser_open_tab',
      ...(options.replacementOf ? { tabId: options.replacementOf } : {}),
      args: {
        url,
        waitUntil: 'domcontentloaded',
        activate: options.activate,
        ...(restore ? { geminiRestore: true } : {}),
        ...(options.replacementOf ? { geminiStartupRecovery: true } : {}),
      },
    },
    signal,
  );
  signal.throwIfAborted();
  const text = opened.text ?? '';
  const { tabId, url: landedUrl } = parseOpenTabResult(text);
  if (!tabId || tabId === options.replacementOf) throw new GeminiTurnError('browser_unavailable');
  options.onTab(tabId);
  if (restore && tabIdSchema.safeParse(tabId).success) {
    const prefix = `tabId: ${tabId}\ngemini-restore: `;
    if (text === `${prefix}human_controlled`) throw new GeminiTurnError('human_controlled');
    if (text === `${prefix}approval`) throw new GeminiTurnError('approval');
  }
  if (landedUrl && geminiWebProvider.isAuthWallUrl(landedUrl)) throw new GeminiTurnError('auth');
  const landed = landedUrl && resolveGeminiPage(landedUrl);
  if (
    !landed ||
    landed.entryUrl !== expected.entryUrl ||
    landed.sessionUrl !== expected.sessionUrl
  ) {
    throw new GeminiTurnError('page_changed');
  }
  return { driver, tabId, signal };
}

function parseObservation(text: string | undefined): GeminiObservation {
  try {
    return geminiObservationSchema.parse(JSON.parse(text ?? ''));
  } catch {
    const legacyUrl = text && parseSnapshotUrl(text);
    if (legacyUrl && geminiWebProvider.isAuthWallUrl(legacyUrl)) throw new GeminiTurnError('auth');
    if (legacyUrl && resolveGeminiPage(legacyUrl))
      throw new GeminiTurnError('unsupported_observation');
    throw new GeminiTurnError('browser_unavailable');
  }
}

export async function observeGemini(tab: GeminiTab): Promise<GeminiObservation> {
  tab.signal.throwIfAborted();
  const response = await tab.driver.invoke(
    { name: 'browser_snapshot', tabId: tab.tabId, args: { geminiTask: true } },
    tab.signal,
  );
  tab.signal.throwIfAborted();
  return parseObservation(response.text);
}

function checkPage(observation: GeminiObservation, expectedUrl: string, allowBinding = false) {
  if (observation.blocked === 'auth' || geminiWebProvider.isAuthWallUrl(observation.url)) {
    throw new GeminiTurnError('auth');
  }
  const seen = resolveGeminiPage(observation.url);
  const expected = resolveGeminiPage(expectedUrl);
  if (
    !seen ||
    !expected ||
    seen.entryUrl !== expected.entryUrl ||
    (seen.sessionUrl !== expected.sessionUrl && (!allowBinding || expected.sessionUrl))
  ) {
    throw new GeminiTurnError('page_changed');
  }
  return seen;
}

function checkBlocking(observation: GeminiObservation): void {
  if (observation.blocked !== 'none') throw new GeminiTurnError(observation.blocked);
}

export function checkGeminiPage(observation: GeminiObservation, expectedUrl: string): void {
  checkPage(observation, expectedUrl);
  checkBlocking(observation);
}

function normalized(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

function sameHistory(left: GeminiObservation, right: GeminiObservation): boolean {
  return (
    left.userCount === right.userCount &&
    left.replyCount === right.replyCount &&
    left.lastUserText === right.lastUserText &&
    left.lastReplyText === right.lastReplyText
  );
}

interface PrepareGeminiSubmission extends GeminiTab {
  expectedUrl: string;
  mode: GeminiMode;
  promptText: string;
  prior?: GeminiObservation;
  attempts?: number;
  pollMs?: number;
  beforeClick: (checkpoint: GeminiSubmissionCheckpoint) => void;
  prefillOnly?: boolean;
  waitForPrefillRetry?: (ms: number, signal: AbortSignal) => Promise<void>;
  wavePrefills?: Map<string, string>;
  matchRestoredPrefill?: (text: string) => boolean;
  initiallyBusy?: boolean;
  firstObservation?: GeminiObservation;
}

export async function submitGeminiPrompt(
  options: PrepareGeminiSubmission,
): Promise<string | undefined> {
  const { driver, tabId, signal, mode, expectedUrl, prior } = options;
  let promptText = options.promptText;
  let matching = options.matchRestoredPrefill;
  const existingThread = Boolean(resolveGeminiPage(expectedUrl)?.sessionUrl);
  const attempts = options.attempts ?? (existingThread ? 100 : 45);
  const pollMs = options.pollMs ?? 500;
  let initial: GeminiObservation | undefined;
  let switches = 0;
  let eligibleSinceSwitch = 0;
  let historyLoading = false;
  const wave =
    options.prefillOnly && mode === 'task' && !existingThread ? options.wavePrefills : undefined;
  // Only retry readiness checks. Never replay a write, submit, or open another tab.
  const backoff = [3000, 6000, 12000];
  let retries = 0;
  async function retryReady() {
    const delay = backoff[retries];
    if (!wave || delay === undefined) return false;
    signal.throwIfAborted();
    retries++;
    await (options.waitForPrefillRetry ?? sleepAbortable)(delay, signal);
    signal.throwIfAborted();
    return true;
  }
  async function readCurrent() {
    for (;;) {
      try {
        return await observeGemini(options);
      } catch (error) {
        if (geminiFailureReason(error) !== 'page_busy' || !(await retryReady())) throw error;
      }
    }
  }
  async function checkDraft(page: GeminiObservation) {
    if (!page.inputText) return;
    if (!wave || page.userCount || page.replyCount) throw new GeminiTurnError('draft_present');
    if (matching) {
      if (page.inputText !== promptText && matching(page.inputText)) promptText = page.inputText;
      matching = undefined;
    }
    if (page.inputText === promptText) return;

    // Task text can change after a launch. The persisted status alone is not proof.
    const sourceId = wave.get(page.inputText);
    if (!sourceId || sourceId === tabId) throw new GeminiTurnError('draft_present');
    const source = await observeGemini({ driver, tabId: sourceId, signal });
    checkGeminiPage(source, expectedUrl);
    if (
      source.mode !== 'task' ||
      !source.inputRef ||
      source.generating ||
      source.userCount ||
      source.replyCount ||
      source.inputText !== page.inputText
    )
      throw new GeminiTurnError('draft_present');
  }

  const dismissed = new Set<string>();
  async function dismissMentions(page: GeminiObservation) {
    if (!wave || !page.mentionsOpen) return false;
    if (!page.inputReady || !page.inputText || page.generating || page.userCount || page.replyCount)
      throw new GeminiTurnError('input_unavailable');
    if (!dismissed.has(page.inputText)) {
      await checkDraft(page);
      await driver.invoke(
        {
          name: 'browser_press_key',
          tabId,
          args: { key: 'Escape', geminiMentionDraft: page.inputText, includeSnapshot: false },
        },
        signal,
      );
      dismissed.add(page.inputText);
    }
    return true;
  }

  if (options.initiallyBusy && !(await retryReady())) throw new GeminiTurnError('page_busy');
  let deadline = attempts;
  for (let attempt = 0; ; attempt += 1) {
    if (attempt >= deadline) {
      if (!(await retryReady())) break;
      deadline += Math.min(5, attempts);
      switches = 0;
      eligibleSinceSwitch = 0;
    } else if (attempt > 0) {
      const delay = existingThread && attempt >= 6 && options.pollMs === undefined ? 1_250 : pollMs;
      await sleepAbortable(delay, signal);
    }
    let observed: GeminiObservation;
    try {
      observed = (attempt === 0 ? options.firstObservation : undefined) ?? (await readCurrent());
    } catch (error) {
      if (
        historyLoading &&
        signal.aborted &&
        signal.reason instanceof Error &&
        signal.reason.name === 'TimeoutError'
      )
        throw new GeminiTurnError('history_unavailable');
      throw error;
    }
    checkGeminiPage(observed, expectedUrl);
    if (wave && (observed.userCount || observed.replyCount || observed.generating))
      throw new GeminiTurnError('history_changed');
    if (await dismissMentions(observed)) continue;
    historyLoading =
      existingThread &&
      (!observed.userCount ||
        !observed.lastUserText ||
        Boolean(
          prior &&
          (observed.userCount < prior.userCount ||
            observed.replyCount < prior.replyCount ||
            (prior.lastReplyText && !observed.lastReplyText)),
        ));
    if (observed.mode === mode && observed.inputReady && !observed.generating) {
      await checkDraft(observed);
      if (!observed.inputRef || historyLoading) continue;
      initial = observed;
      break;
    }
    if (existingThread || mode !== 'task' || observed.mode !== 'chat' || !observed.taskRef) {
      eligibleSinceSwitch = 0;
      continue;
    }
    eligibleSinceSwitch += 1;
    if (switches === 0 || (switches === 1 && eligibleSinceSwitch >= 6)) {
      await checkDraft(observed);
      switches += 1;
      eligibleSinceSwitch = 0;
      try {
        await driver.invoke(
          { name: 'browser_click', tabId, args: { target: observed.taskRef } },
          signal,
        );
      } catch (error) {
        // A restored draft may open the picker between the snapshot and guarded click.
        if (!wave || signal.aborted) throw error;
        const latest = await observeGemini(options);
        checkGeminiPage(latest, expectedUrl);
        if (latest.mode !== 'chat' || !(await dismissMentions(latest))) throw error;
        switches--;
      }
    }
  }
  if (!initial?.inputRef) {
    throw new GeminiTurnError(historyLoading ? 'history_unavailable' : 'input_unavailable');
  }
  if (
    prior
      ? !sameHistory(initial, prior)
      : !existingThread && (initial.userCount > 0 || initial.replyCount > 0)
  ) {
    throw new GeminiTurnError('history_changed');
  }

  signal.throwIfAborted();
  if (!initial.inputText || initial.inputText !== promptText)
    await driver.invoke(
      {
        name: 'browser_type',
        tabId,
        args: {
          target: initial.inputRef,
          text: promptText,
          clear: false,
          submit: false,
          ...(initial.inputText ? { geminiReplaceDraft: initial.inputText } : {}),
        },
      },
      signal,
    );

  if (options.prefillOnly) {
    let opened = false;
    let selected = false;
    let modelDeadline = wave ? 8 : 3;
    let confirmedText = false;
    for (let attempt = 0; ; attempt++) {
      if (attempt >= modelDeadline) {
        if (!confirmedText || !(await retryReady())) break;
        modelDeadline += 3;
      } else if (attempt) await sleepAbortable(pollMs, signal);
      const current = await readCurrent();
      checkGeminiPage(current, expectedUrl);
      if (current.mode !== mode || current.generating || !sameHistory(initial, current))
        throw new GeminiTurnError('history_changed');
      if (!current.inputReady || current.inputText !== promptText || !promptText) {
        if (confirmedText || opened || selected) throw new GeminiTurnError('prefill_mismatch');
        continue;
      }
      confirmedText = true;
      // A model failure must not strand the next tab with this restored draft.
      // checkDraft still verifies the live source before every replacement.
      if (wave && current.inputRef) wave.set(promptText, tabId);
      if (await dismissMentions(current)) continue;
      if (!wave || current.neonSelected) return;
      if (selected) continue;
      const target = current.neonRef ?? (!opened ? current.modelRef : undefined);
      if (!target) continue;
      if (current.neonRef) selected = true;
      else opened = true;
      await driver.invoke({ name: 'browser_click', tabId, args: { target } }, signal);
    }
    throw new GeminiTurnError('prefill_mismatch');
  }

  let sendReady = false;
  for (let attempt = 0; attempt < Math.max(2, Math.min(attempts, 12)); attempt += 1) {
    if (attempt > 0) await sleepAbortable(pollMs, signal);
    const current = await observeGemini(options);
    checkGeminiPage(current, expectedUrl);
    if (current.mode !== mode || current.generating || !sameHistory(initial, current)) {
      throw new GeminiTurnError('history_changed');
    }
    if (
      !current.inputReady ||
      !current.sendRef ||
      normalized(current.inputText) !== normalized(promptText)
    ) {
      sendReady = false;
      continue;
    }
    if (!sendReady) {
      sendReady = true;
      continue;
    }
    const checkpoint = {
      expectedUrl,
      mode,
      promptText,
      userCount: current.userCount,
      replyCount: current.replyCount,
    };
    signal.throwIfAborted();
    options.beforeClick(checkpoint);
    try {
      await driver.invoke(
        { name: 'browser_click', tabId, args: { target: current.sendRef } },
        signal,
      );
      return;
    } catch (error) {
      // Once the click reaches IPC, even an error can report a completed input.
      return geminiFailureReason(error);
    }
  }
  throw new GeminiTurnError('send_unavailable');
}

export function geminiMatchingExtraPairUrl(
  observation: GeminiObservation,
  checkpoint: GeminiSubmissionCheckpoint,
  boundUrl?: string,
): string | undefined {
  const hasExtraReply = observation.replyCount === checkpoint.replyCount + 2;
  const awaitingExtraReply =
    observation.generating &&
    observation.lastReplyText === '' &&
    observation.replyCount === checkpoint.replyCount + 1;
  if (
    observation.mode !== 'task' ||
    checkpoint.mode !== 'task' ||
    observation.blocked !== 'none' ||
    observation.userCount !== checkpoint.userCount + 2 ||
    (!hasExtraReply && !awaitingExtraReply) ||
    observation.lastUserText.trim() !== checkpoint.promptText.trim()
  )
    return undefined;

  return checkPage(observation, boundUrl ?? checkpoint.expectedUrl, !boundUrl).sessionUrl;
}

export function checkGeminiSubmission(
  observation: GeminiObservation,
  checkpoint: GeminiSubmissionCheckpoint,
  boundUrl?: string,
) {
  const page = checkPage(observation, boundUrl ?? checkpoint.expectedUrl, !boundUrl);
  if (observation.mode !== checkpoint.mode && observation.mode !== 'unknown') {
    throw new GeminiTurnError('page_changed');
  }
  const lastUserText = normalized(observation.lastUserText);
  const matchingUser = lastUserText === normalized(checkpoint.promptText);
  if (
    observation.userCount > checkpoint.userCount + 1 ||
    (observation.userCount === checkpoint.userCount + 1 && lastUserText && !matchingUser)
  ) {
    throw new GeminiTurnError('history_changed');
  }
  const acknowledged =
    observation.mode === checkpoint.mode &&
    observation.userCount === checkpoint.userCount + 1 &&
    matchingUser;
  return {
    acknowledged,
    sessionUrl: acknowledged ? page.sessionUrl : undefined,
    replyText:
      acknowledged &&
      page.sessionUrl &&
      observation.blocked === 'none' &&
      !observation.generating &&
      observation.inputReady &&
      observation.replyCount === checkpoint.replyCount + 1
        ? observation.lastReplyText.trim()
        : undefined,
  };
}
