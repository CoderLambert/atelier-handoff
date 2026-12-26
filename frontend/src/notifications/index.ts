/**
 * @file 管理全局通知与提示音偏好、播放服务及窗口唤醒。
 * @implementation 优先使用桌面 profile IPC 桥接持久化，在 SSE 接收到 run.finished 时自动裁决提示音和窗口焦点。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import { useEffect, useState } from 'react';
import type { RunStatus } from '@shared/types';
import {
  defaultDesktopUiNotifications,
  resolveDesktopUiNotifications,
  type DesktopUiNotifications,
  type SoundTheme,
} from '@shared/desktop/ui-notifications';
import {
  canShowDesktopSystemNotification,
  desktopUiNotificationsClient,
  isDesktopUiNotificationsAvailable,
} from '@/desktop-rpc/ui-notifications';
import { soundChime } from './sound-chime';

const STORAGE_KEY = STORAGE_KEYS.uiNotifications;

let inMemoryNotifications: DesktopUiNotifications = defaultDesktopUiNotifications;
const subscribers = new Set<(notifications: DesktopUiNotifications) => void>();

function readLocalBackup(): DesktopUiNotifications {
  if (typeof window === 'undefined') return defaultDesktopUiNotifications;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return resolveDesktopUiNotifications(JSON.parse(raw));
  } catch {
    // Ignore storage parse failure
  }
  return defaultDesktopUiNotifications;
}

function writeLocalBackup(notifications: DesktopUiNotifications): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(notifications));
  } catch {
    // Ignore storage quota failure
  }
}

export function initializeUiNotificationsSync(): DesktopUiNotifications {
  inMemoryNotifications = readLocalBackup();
  return inMemoryNotifications;
}

export async function initializeUiNotifications(): Promise<DesktopUiNotifications> {
  if (isDesktopUiNotificationsAvailable()) {
    try {
      const persisted = await desktopUiNotificationsClient.get();
      if (persisted) {
        inMemoryNotifications = resolveDesktopUiNotifications(persisted);
        writeLocalBackup(inMemoryNotifications);
        subscribers.forEach((callback) => callback(inMemoryNotifications));
        return inMemoryNotifications;
      }
    } catch {
      // Fall through to local backup
    }
  }
  inMemoryNotifications = readLocalBackup();
  subscribers.forEach((callback) => callback(inMemoryNotifications));
  return inMemoryNotifications;
}

export function getUiNotifications(): DesktopUiNotifications {
  return inMemoryNotifications;
}

export function setUiNotifications(patch: Partial<DesktopUiNotifications>): DesktopUiNotifications {
  const next = resolveDesktopUiNotifications({
    ...inMemoryNotifications,
    ...patch,
  });
  inMemoryNotifications = next;
  writeLocalBackup(next);
  subscribers.forEach((callback) => callback(next));
  if (isDesktopUiNotificationsAvailable()) {
    void desktopUiNotificationsClient.set(next).catch(() => undefined);
  }
  return next;
}

export function playTestSound(theme?: SoundTheme): void {
  const chosenTheme = theme ?? inMemoryNotifications.soundTheme;
  soundChime.playCompletionChime(chosenTheme, inMemoryNotifications.volume);
}

export function notifyRunFinished(status?: RunStatus, sessionId?: string): void {
  const config = inMemoryNotifications;

  if (status === 'completed' && config.completionSound) {
    soundChime.playCompletionChime(config.soundTheme, config.volume);
  } else if ((status === 'failed' || status === 'interrupted') && config.failureSound) {
    soundChime.playFailureChime(config.volume);
  }

  if (config.focusOnCompletion) {
    if (isDesktopUiNotificationsAvailable()) {
      void desktopUiNotificationsClient.focusWindow().catch(() => undefined);
    }
    if (typeof window !== 'undefined') {
      window.focus();
      window.dispatchEvent(
        new CustomEvent('atelier:run-finished', {
          detail: { sessionId, status },
        }),
      );
    }
  }

  if (
    config.systemNotifications &&
    typeof document !== 'undefined' &&
    (document.visibilityState === 'hidden' || !document.hasFocus()) &&
    (status === 'completed' || status === 'failed')
  ) {
    showSystemNotification(
      status === 'completed' ? '✅ 对话任务已完成' : '❌ 对话任务执行失败',
      status === 'completed'
        ? 'AI 已完成当前回复，点击返回工作台查看。'
        : '当前对话任务执行失败，请返回工作台查看详情。',
    );
  }
}

export function showSystemNotification(title: string, body: string): void {
  if (canShowDesktopSystemNotification()) {
    void desktopUiNotificationsClient
      .showSystemNotification({ title: title.slice(0, 160), body: body.slice(0, 500) })
      .catch(() => undefined);
    return;
  }
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  const openBrowserNotification = () => {
    try {
      const popup = new Notification(title.slice(0, 160), { body: body.slice(0, 500) });
      popup.onclick = () => window.focus();
    } catch {
      // Ignore unsupported browser notification context
    }
  };
  if (Notification.permission === 'granted') {
    openBrowserNotification();
  } else if (Notification.permission === 'default') {
    void Notification.requestPermission()
      .then((perm) => {
        if (perm === 'granted') openBrowserNotification();
      })
      .catch(() => undefined);
  }
}

export function notifyScheduledTaskResult(detail: {
  taskTitle?: string;
  status?: RunStatus;
  sessionId?: string;
  summary?: string;
  error?: string | null;
  exitCode?: number | null;
  durationMs?: number | null;
  outputChanged?: boolean | null;
}): void {
  notifyRunFinished(detail.status, detail.sessionId);
  const succeeded = detail.status === 'completed';
  const titlePrefix = succeeded ? '✅ 定时任务已完成' : '❌ 定时任务执行失败';
  const title = detail.taskTitle ? `${titlePrefix} · ${detail.taskTitle}` : titlePrefix;
  const metaParts: string[] = [];
  if (typeof detail.exitCode === 'number') metaParts.push(`退出码 ${detail.exitCode}`);
  if (typeof detail.durationMs === 'number') {
    metaParts.push(
      detail.durationMs < 1000
        ? `${detail.durationMs}ms`
        : `${(detail.durationMs / 1000).toFixed(1)}s`,
    );
  }
  if (detail.outputChanged === true) metaParts.push('输出有变化');
  const firstLine = (detail.error || detail.summary || '')
    .trim()
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find(Boolean);
  const body = [
    metaParts.join(' · '),
    firstLine || (succeeded ? '任务已执行完成。' : '请查看运行日志排查错误。'),
  ]
    .filter(Boolean)
    .join('\n');
  if (inMemoryNotifications.systemNotifications) {
    showSystemNotification(title, body);
  }
}

export function sendTestSystemNotification(title: string, body: string): void {
  showSystemNotification(title, body);
}

export function useUiNotifications() {
  const [notifications, setNotifications] = useState<DesktopUiNotifications>(inMemoryNotifications);

  useEffect(() => {
    setNotifications(inMemoryNotifications);
    subscribers.add(setNotifications);
    return () => {
      subscribers.delete(setNotifications);
    };
  }, []);

  return {
    notifications,
    setNotifications,
    updateNotifications: setUiNotifications,
    playTestSound,
    sendTestSystemNotification,
  };
}
