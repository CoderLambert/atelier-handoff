/**
 * @file 宿主通用自定义文件查看器注册表与按扩展名默认查看器偏好存储。
 * @implementation 支持插件动态注册自定义查看器（如 Excalidraw、CSV、3D、Mermaid），按优先级匹配文件，并在插件卸载时自动注销，同时持久化用户“设为 .ext 默认打开方式”偏好。
 * @updated 2027-01-01T16:56:40+08:00
 */
import {
  STORAGE_KEYS,
  readLocalStorageItem,
  removeLocalStorageItem,
  writeLocalStorageItem,
} from '@/app/storage-keys';
import type {
  AtelierFileViewerRegistration,
  AtelierRegisteredFileViewer,
} from '@shared/plugins/host-sdk-contract';

const DEFAULT_PRIORITY = 100;
const STORAGE_KEY = STORAGE_KEYS.preferredFileViewers;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface InternalViewerEntry extends AtelierRegisteredFileViewer {
  readonly normalizedExtensions: ReadonlySet<string>;
  readonly match?: (filePath: string) => boolean;
}

export interface FileViewerRegistry {
  register(
    pluginId: string,
    registration: AtelierFileViewerRegistration,
    canWriteWorkspace?: boolean,
  ): () => void;
  unregisterPlugin(pluginId: string): void;
  getForFile(filePath: string): readonly AtelierRegisteredFileViewer[];
  subscribe(listener: () => void): () => void;
  getPreferredViewer(extension: string): string | null;
  setPreferredViewer(extension: string, viewerId: string | null): void;
}

function normalizeExtension(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.startsWith('.') ? trimmed.slice(1) : trimmed;
}

function extractFileExtension(filePath: string): string {
  const normalized = filePath.replace(/\\/gu, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

function getDefaultStorage(): StorageLike {
  return {
    getItem: readLocalStorageItem,
    setItem: writeLocalStorageItem,
    removeItem: removeLocalStorageItem,
  };
}

function readPreferences(storage: StorageLike | null): Map<string, string> {
  const result = new Map<string, string>();
  if (!storage) return result;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return result;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return result;
    }
    for (const [key, value] of Object.entries(parsed)) {
      const ext = normalizeExtension(key);
      if (ext && typeof value === 'string' && value.trim()) {
        result.set(ext, value.trim());
      }
    }
  } catch {
    // Ignore malformed preference payload.
  }
  return result;
}

function writePreferences(storage: StorageLike | null, prefs: ReadonlyMap<string, string>): void {
  if (!storage) return;
  try {
    if (prefs.size === 0) {
      storage.removeItem(STORAGE_KEY);
      return;
    }
    const obj: Record<string, string> = {};
    for (const [ext, viewerId] of prefs.entries()) {
      obj[ext] = viewerId;
    }
    storage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore quota or storage restriction errors.
  }
}

export function createFileViewerRegistry(options?: {
  readonly storage?: StorageLike | null;
}): FileViewerRegistry {
  const storage = options?.storage === undefined ? getDefaultStorage() : options.storage;
  const entries = new Map<string, InternalViewerEntry>();
  const listeners = new Set<() => void>();
  const preferredByExt = readPreferences(storage);

  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // Isolate subscriber errors.
      }
    }
  };

  return {
    register(
      pluginId: string,
      registration: AtelierFileViewerRegistration,
      canWriteWorkspace = false,
    ): () => void {
      const id = registration.id.trim();
      if (!id) return () => {};
      const key = `${pluginId}::${id}`;
      const normalizedExtensions = new Set<string>();
      if (registration.extensions) {
        for (const ext of registration.extensions) {
          const normalized = normalizeExtension(ext);
          if (normalized) normalizedExtensions.add(normalized);
        }
      }
      entries.set(key, {
        id,
        pluginId,
        label: registration.label.trim() || id,
        priority: Number.isFinite(registration.priority)
          ? Number(registration.priority)
          : DEFAULT_PRIORITY,
        binary:
          registration.binary === 'editable' && !canWriteWorkspace
            ? 'readonly'
            : registration.binary,
        editableText: canWriteWorkspace && registration.editableText ? true : undefined,
        render: registration.render,
        normalizedExtensions,
        match: registration.match,
      });
      notify();
      return () => {
        if (entries.delete(key)) {
          notify();
        }
      };
    },

    unregisterPlugin(pluginId: string): void {
      let changed = false;
      for (const [key, entry] of entries.entries()) {
        if (entry.pluginId === pluginId) {
          entries.delete(key);
          changed = true;
        }
      }
      if (changed) notify();
    },

    getForFile(filePath: string): readonly AtelierRegisteredFileViewer[] {
      const ext = extractFileExtension(filePath);
      const matched: InternalViewerEntry[] = [];
      for (const entry of entries.values()) {
        let matches = false;
        if (ext && entry.normalizedExtensions.has(ext)) {
          matches = true;
        } else if (entry.match) {
          try {
            matches = entry.match(filePath);
          } catch {
            matches = false;
          }
        }
        if (matches) {
          matched.push(entry);
        }
      }
      matched.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
      return matched.map(({ id, pluginId, label, priority, render, editableText, binary }) => ({
        ...(editableText ? { editableText } : {}),
        ...(binary ? { binary } : {}),
        id,
        pluginId,
        label,
        priority,
        render,
      }));
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getPreferredViewer(extension: string): string | null {
      const ext = normalizeExtension(extension);
      if (!ext) return null;
      return preferredByExt.get(ext) ?? null;
    },

    setPreferredViewer(extension: string, viewerId: string | null): void {
      const ext = normalizeExtension(extension);
      if (!ext) return;
      const trimmed = viewerId?.trim() ?? '';
      if (!trimmed) {
        if (preferredByExt.delete(ext)) {
          writePreferences(storage, preferredByExt);
          notify();
        }
        return;
      }
      if (preferredByExt.get(ext) !== trimmed) {
        preferredByExt.set(ext, trimmed);
        writePreferences(storage, preferredByExt);
        notify();
      }
    },
  };
}

export const hostFileViewerRegistry = createFileViewerRegistry();
