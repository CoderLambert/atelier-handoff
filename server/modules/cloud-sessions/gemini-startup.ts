/**
 * @file 预热普通首轮 Gemini 首页并记录控件状态。
 * @implementation 复用同一标签直到就绪，首轮未输入且旧页重新核对通过时才尝试一次新标签。
 * @updated 2027-01-02T00:05:00+08:00
 */
import type { CloudTurn } from '#shared/desktop/cloud-sessions.js';
import type { GeminiObservation } from '#shared/desktop/gemini-observation.js';
import { sleepAbortable } from '#shared/utils/async.js';
import {
  checkGeminiPage,
  geminiFailureReason,
  GeminiTurnError,
  observeGemini,
  openGeminiPage,
  type GeminiTab,
} from './gemini-submission.js';

const MAX_SAMPLES = 100;
const SAMPLES_PER_ATTEMPT = 45;
const FIRST_ATTEMPT_MS = 22_000;

interface GeminiStartupOptions {
  driver: GeminiTab['driver'];
  signal: AbortSignal;
  url: string;
  onTab: (tabId: string) => void;
  startup: NonNullable<CloudTurn['startup']>;
  pollMs?: number;
}

function readinessFailure(observation: GeminiObservation): string | undefined {
  if (observation.generating) return 'page_busy';
  if (observation.mode === 'unknown') return 'mode_unknown';
  if (!observation.inputReady) return 'input_unavailable';
  if (observation.mode === 'chat') return 'task_control_unavailable';
  if (!observation.inputRef) return 'input_control_unavailable';
  return undefined;
}

export async function warmGeminiHome(options: GeminiStartupOptions) {
  const { driver, signal, url, startup, onTab, pollMs = 500 } = options;
  const startedAt = performance.now();
  const elapsed = () => Math.floor(performance.now() - startedAt);
  let sawGeneration = false;

  const observe = async (tab: GeminiTab, attempt: 1 | 2) => {
    const observed = await observeGemini(tab);
    if (startup.samples.length < MAX_SAMPLES) {
      startup.samples.push({
        attempt,
        elapsedMs: elapsed(),
        mode: observed.mode,
        inputReady: observed.inputReady,
        inputControl: Boolean(observed.inputRef),
        taskControl: Boolean(observed.taskRef),
        generating: observed.generating,
        blocked: observed.blocked,
      });
    }
    checkGeminiPage(observed, url);
    if (observed.inputText !== '') throw new GeminiTurnError('draft_present');
    if (
      observed.userCount ||
      observed.replyCount ||
      observed.lastUserText ||
      observed.lastReplyText
    ) {
      throw new GeminiTurnError('history_changed');
    }
    sawGeneration ||= observed.generating;
    return observed;
  };

  const ready = (tab: GeminiTab, observation: GeminiObservation, attempt: 1 | 2) => {
    startup.readyMs = elapsed();
    startup.recovered = attempt === 2;
    return { tabId: tab.tabId, observation };
  };

  const warm = async (tab: GeminiTab, attempt: 1 | 2) => {
    let switches = 0;
    let eligibleSinceSwitch = 0;
    let failure = 'input_unavailable';
    for (let poll = 0; poll < SAMPLES_PER_ATTEMPT; poll += 1) {
      if (poll > 0) await sleepAbortable(pollMs, signal);
      const observed = await observe(tab, attempt);
      const reason = readinessFailure(observed);
      if (!reason) return { observation: observed };
      failure = reason;
      if (attempt === 1 && elapsed() >= FIRST_ATTEMPT_MS) break;
      if (reason !== 'task_control_unavailable' || !observed.taskRef) {
        eligibleSinceSwitch = 0;
        continue;
      }
      eligibleSinceSwitch += 1;
      if (switches === 0 || (switches === 1 && eligibleSinceSwitch >= 6)) {
        switches += 1;
        eligibleSinceSwitch = 0;
        signal.throwIfAborted();
        await driver.invoke(
          { name: 'browser_click', tabId: tab.tabId, args: { target: observed.taskRef } },
          signal,
        );
      }
    }
    return { failure };
  };

  const open = (replacementOf?: string) =>
    openGeminiPage({ driver, url, signal, activate: true, onTab, replacementOf });
  try {
    const original = await open();
    const first = await warm(original, 1);
    if (first.observation) return ready(original, first.observation, 1);

    startup.firstFailure = first.failure;
    const confirmation = await observe(original, 1);
    if (!readinessFailure(confirmation)) return ready(original, confirmation, 1);
    if (sawGeneration) throw new GeminiTurnError('page_busy');

    signal.throwIfAborted();
    const replacement = await open(original.tabId);
    const second = await warm(replacement, 2);
    if (second.observation) return ready(replacement, second.observation, 2);
    throw new GeminiTurnError(second.failure);
  } catch (error) {
    startup.firstFailure ??= geminiFailureReason(error);
    throw error;
  }
}
