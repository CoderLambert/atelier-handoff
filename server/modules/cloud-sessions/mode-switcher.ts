/**
 * @file 切换并二次核验云端 Web 会话的「任务」模式开关。
 * @implementation 针对 SPA 水合期吞点击与陈旧引用异常进行有界渐进重试，支持控件激活属性与标题语义双重核验，并在失败时输出脱敏 AX 快照诊断。
 * @updated 2026-12-28T09:45:00Z
 */
import type { CloudSessionProvider } from './providers.js';
import {
  defaultSleep,
  findFirstRefWithRetries,
  isStalePageRefError,
  matchesAnyPattern,
  parseSnapshotUrl,
  snapshotMatchesAnyLinePattern,
} from './snapshot-parser.js';
import type { CloudSessionBrowserDriver } from './types.js';

const MAX_TASK_SWITCH_ROUNDS = 5;

function isControlAlreadyActive(line: string | undefined): boolean {
  if (!line) return false;
  return (
    line.includes('[selected]') ||
    line.includes('[pressed]') ||
    line.includes('[checked]') ||
    line.includes('[current]')
  );
}

function sanitizeSnapshotLineForDiagnostic(line: string | undefined): string {
  if (!line) return 'none';
  return line
    .replace(/\s*\[?value="(?:[^"\\]|\\.)*"\]?/g, '')
    .replace(/\s*\[ref=r\d+-\d+\]/g, '')
    .trim()
    .slice(0, 120);
}

async function hasTaskModeHeading(
  driver: CloudSessionBrowserDriver,
  tabId: string,
  provider: CloudSessionProvider,
  signal?: AbortSignal,
): Promise<{ matched: boolean; latestUrl?: string }> {
  if (!provider.taskModeHeadingPatterns?.length) return { matched: false };
  const snap = await driver.invoke(
    { name: 'browser_snapshot', tabId, args: { find: { role: 'heading' } } },
    signal,
  );
  const text = snap.text ?? '';
  return {
    matched: snapshotMatchesAnyLinePattern(text, provider.taskModeHeadingPatterns),
    latestUrl: parseSnapshotUrl(text),
  };
}

export async function ensureTaskModeActive(params: {
  driver: CloudSessionBrowserDriver;
  tabId: string;
  provider: CloudSessionProvider;
  maxInitialAttempts: number;
  pollIntervalMs: number;
  signal?: AbortSignal;
}): Promise<{
  confirmed: boolean;
  latestUrl?: string;
  locatedInput?: { ref?: string; line?: string; latestUrl?: string };
  diagnostic?: string;
}> {
  const { driver, tabId, provider, maxInitialAttempts, pollIntervalMs, signal } = params;
  const queries = provider.taskModeFindQueries;
  if (!queries?.length) return { confirmed: true };

  let latestUrl: string | undefined;
  let lastToggleLine: string | undefined;
  let lastInputLine: string | undefined;

  for (let round = 0; round < MAX_TASK_SWITCH_ROUNDS; round += 1) {
    const toggle = await findFirstRefWithRetries(
      driver,
      tabId,
      queries,
      round === 0 ? Math.max(maxInitialAttempts, 6) : 2,
      pollIntervalMs,
      signal,
    );
    latestUrl = toggle.latestUrl ?? latestUrl;
    lastToggleLine = toggle.line ?? lastToggleLine;
    if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
      return { confirmed: false, latestUrl };
    }

    if (!toggle.ref) {
      const fallbackInput = await findFirstRefWithRetries(
        driver,
        tabId,
        provider.inputFindQueries,
        1,
        Math.min(pollIntervalMs, 250),
        signal,
      );
      latestUrl = fallbackInput.latestUrl ?? latestUrl;
      lastInputLine = fallbackInput.line ?? lastInputLine;
      if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
        return { confirmed: false, latestUrl };
      }
      if (!matchesAnyPattern(fallbackInput.line, provider.chatModeInputPatterns)) {
        if (matchesAnyPattern(fallbackInput.line, provider.taskModeInputPatterns)) {
          return { confirmed: true, latestUrl, locatedInput: fallbackInput };
        }
        const headingCheck = await hasTaskModeHeading(driver, tabId, provider, signal);
        latestUrl = headingCheck.latestUrl ?? latestUrl;
        if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
          return { confirmed: false, latestUrl };
        }
        if (headingCheck.matched) {
          return { confirmed: true, latestUrl, locatedInput: fallbackInput };
        }
      }
      return {
        confirmed: false,
        latestUrl,
        diagnostic: `toggle=absent, input=${sanitizeSnapshotLineForDiagnostic(lastInputLine)}`,
      };
    }

    let toggleActive = isControlAlreadyActive(toggle.line);
    if (!toggleActive) {
      try {
        await driver.invoke({ name: 'browser_click', tabId, args: { target: toggle.ref } }, signal);
      } catch (error) {
        if (!isStalePageRefError(error)) throw error;
        const retried = await findFirstRefWithRetries(
          driver,
          tabId,
          queries,
          2,
          pollIntervalMs,
          signal,
        );
        latestUrl = retried.latestUrl ?? latestUrl;
        lastToggleLine = retried.line ?? lastToggleLine;
        if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
          return { confirmed: false, latestUrl };
        }
        if (!retried.ref) continue;
        if (!isControlAlreadyActive(retried.line)) {
          try {
            await driver.invoke(
              { name: 'browser_click', tabId, args: { target: retried.ref } },
              signal,
            );
          } catch (retryError) {
            if (isStalePageRefError(retryError)) continue;
            throw retryError;
          }
        }
      }
      const settleMs = Math.min(pollIntervalMs * (round + 1), 1_000);
      await defaultSleep(settleMs, signal);

      const verifiedToggle = await findFirstRefWithRetries(
        driver,
        tabId,
        queries,
        2,
        Math.min(pollIntervalMs, 250),
        signal,
      );
      latestUrl = verifiedToggle.latestUrl ?? latestUrl;
      lastToggleLine = verifiedToggle.line ?? lastToggleLine;
      if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
        return { confirmed: false, latestUrl };
      }
      toggleActive = isControlAlreadyActive(verifiedToggle.line);
    }

    const inputSnap = await findFirstRefWithRetries(
      driver,
      tabId,
      provider.inputFindQueries,
      2,
      Math.min(pollIntervalMs, 250),
      signal,
    );
    latestUrl = inputSnap.latestUrl ?? latestUrl;
    lastInputLine = inputSnap.line ?? lastInputLine;
    if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
      return { confirmed: false, latestUrl };
    }

    if (matchesAnyPattern(inputSnap.line, provider.chatModeInputPatterns)) {
      if (round + 1 < MAX_TASK_SWITCH_ROUNDS) {
        await defaultSleep(Math.min(pollIntervalMs, 300), signal);
      }
      continue;
    }

    if (toggleActive || matchesAnyPattern(inputSnap.line, provider.taskModeInputPatterns)) {
      return { confirmed: true, latestUrl, locatedInput: inputSnap };
    }

    const headingCheck = await hasTaskModeHeading(driver, tabId, provider, signal);
    latestUrl = headingCheck.latestUrl ?? latestUrl;
    if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
      return { confirmed: false, latestUrl };
    }
    if (headingCheck.matched) {
      return { confirmed: true, latestUrl, locatedInput: inputSnap };
    }

    if (round + 1 < MAX_TASK_SWITCH_ROUNDS) {
      await defaultSleep(Math.min(pollIntervalMs, 300), signal);
    }
  }

  return {
    confirmed: false,
    latestUrl,
    diagnostic: `toggle=${sanitizeSnapshotLineForDiagnostic(lastToggleLine)}, input=${sanitizeSnapshotLineForDiagnostic(lastInputLine)}`,
  };
}
