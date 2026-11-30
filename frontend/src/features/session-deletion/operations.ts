import { useMemo, useSyncExternalStore } from 'react';
import { z } from 'zod';

const storageKey = 'atelier:session-deletions';
const changes = new EventTarget();
const operationsSchema = z.array(z.uuid());
let fallback: string | undefined;
const empty: string[] = [];

function snapshot(): string | undefined {
  try {
    return fallback ?? localStorage.getItem(storageKey) ?? undefined;
  } catch {
    return fallback;
  }
}

function parse(raw?: string): string[] {
  if (!raw) return empty;
  try {
    return operationsSchema.safeParse(JSON.parse(raw)).data ?? empty;
  } catch {
    return empty;
  }
}

function save(ids: string[]) {
  const value = JSON.stringify(ids);
  try {
    localStorage.setItem(storageKey, value);
    fallback = undefined;
  } catch {
    fallback = value;
  }
  changes.dispatchEvent(new Event('change'));
}

export function trackSessionDeletion(id: string) {
  const ids = parse(snapshot());
  if (!ids.includes(id)) save([id, ...ids].slice(0, 30));
}

export function dismissSessionDeletion(id: string) {
  save(parse(snapshot()).filter((operationId) => operationId !== id));
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) listener();
  };
  changes.addEventListener('change', listener);
  window.addEventListener('storage', onStorage);
  return () => {
    changes.removeEventListener('change', listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useTrackedSessionDeletions() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => undefined);
  return useMemo(() => parse(raw), [raw]);
}
