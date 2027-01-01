/**
 * @file Manages subscriptions scoped to a single Orca frame or document.
 * @implementation Gives each registration its own disposable and drops listeners on teardown.
 * @updated 2027-01-01T02:34:55+08:00
 */
export function createEvents() {
  const listeners = new Map<string, Set<(value: unknown) => void>>();
  let closed = false;
  function on(name: string, listener: (value: unknown) => void, initial?: () => unknown) {
    if (closed) throw new Error('Frame closed');
    const set = listeners.get(name) ?? new Set();
    const notify = (value: unknown) => {
      try {
        listener(value);
      } catch (error) {
        console.error('Orca event listener failed', error);
      }
    };
    set.add(notify);
    listeners.set(name, set);
    if (initial)
      queueMicrotask(() => {
        if (!closed && set.has(notify)) notify(initial());
      });
    return {
      dispose() {
        set.delete(notify);
        if (!set.size && listeners.get(name) === set) listeners.delete(name);
      },
    };
  }
  return {
    on,
    emit(name: string, value: unknown) {
      for (const listener of listeners.get(name) ?? []) {
        listener(value);
      }
    },
    dispose() {
      closed = true;
      listeners.clear();
    },
  };
}
