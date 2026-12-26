/**
 * @file 切换并二次核验云端 Web 会话的「任务」模式开关。
 * @implementation 针对 SPA 水合期吞点击与陈旧引用异常进行有界重试，并在注入文本前确认输入框已脱离普通对话模式。
 * @updated 2026-12-26T13:32:00Z
 */
import type { CloudSessionProvider } from './providers.js';
import {
  defaultSleep,
  findFirstRefWithRetries,
  isStalePageRefError,
  matchesAnyPattern,
} from './snapshot-parser.js';
import type { CloudSessionBrowserDriver } from './types.js';

const MAX_TASK_SWITCH_ROUNDS = 3;

function isControlAlreadyActive(line: string | undefined): boolean {
  if (!line) return false;
  return line.includes('[selected]') || line.includes('[pressed]') || line.includes('[checked]');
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
}> {
  const { driver, tabId, provider, maxInitialAttempts, pollIntervalMs, signal } = params;
  const queries = provider.taskModeFindQueries;
  if (!queries?.length) return { confirmed: true };

  let latestUrl: string | undefined;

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
      if (latestUrl && provider.isAuthWallUrl(latestUrl)) {
        return { confirmed: false, latestUrl };
      }
      if (
        !matchesAnyPattern(fallbackInput.line, provider.chatModeInputPatterns) &&
        matchesAnyPattern(fallbackInput.line, provider.taskModeInputPatterns)
      ) {
        return { confirmed: true, latestUrl, locatedInput: fallbackInput };
      }
      return { confirmed: false, latestUrl };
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
      await defaultSleep(Math.min(pollIntervalMs, 400), signal);

      const verifiedToggle = await findFirstRefWithRetries(
        driver,
        tabId,
        queries,
        2,
        Math.min(pollIntervalMs, 250),
        signal,
      );
      latestUrl = verifiedToggle.latestUrl ?? latestUrl;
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

    if (round + 1 < MAX_TASK_SWITCH_ROUNDS) {
      await defaultSleep(Math.min(pollIntervalMs, 300), signal);
    }
  }

  return { confirmed: false, latestUrl };
}
