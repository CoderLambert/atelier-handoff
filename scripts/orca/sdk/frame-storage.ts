/**
 * @file Provides private ephemeral Web Storage to an opaque Orca frame.
 * @implementation Bounds preference count and value length and permits an adapter-specific key prefix.
 * @updated 2027-01-01T02:34:55+08:00
 */
export function createFrameStorage(prefix = '', initial: Record<string, string> = {}): Storage {
  const entries = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return entries.size;
    },
    key: (i: number) => [...entries.keys()][i] ?? null,
    clear: () => entries.clear(),
    getItem: (key) => entries.get(String(key)) ?? null,
    removeItem: (key) => entries.delete(String(key)),
    setItem(key, value) {
      key = String(key);
      value = String(value);
      if (
        key.startsWith(prefix) &&
        key.length <= 256 &&
        value.length <= 262144 &&
        (entries.size < 100 || entries.has(key))
      )
        entries.set(key, value);
    },
  };
  for (const [key, value] of Object.entries(initial)) storage.setItem(key, value);
  return storage;
}
