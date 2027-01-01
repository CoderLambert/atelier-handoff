/**
 * @file Bounds Orca RPC and adapter requests.
 * @implementation Propagates caller cancellation, lifetime teardown and per-call deadlines through one abort signal.
 * @updated 2027-01-01T02:34:55+08:00
 */
export interface FrameCallOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}
const deadlines = new WeakMap<AbortSignal, number>();
export function deadlineFor(signal?: AbortSignal) {
  return signal ? deadlines.get(signal) : undefined;
}
export function bindDeadline(signal: AbortSignal, deadline: number) {
  deadlines.set(signal, deadline);
}
export function frameError(code: string, message: string) {
  return Object.assign(new Error(message), { code, retryable: false });
}
export async function bounded<T>(
  lifetime: AbortSignal,
  options: FrameCallOptions,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const timeout = options.timeoutMs ?? 60000;
  if (!Number.isFinite(timeout) || timeout <= 0)
    throw frameError('invalid_params', 'Invalid timeout');
  const timerController = new AbortController();
  const signal = AbortSignal.any([
    lifetime,
    timerController.signal,
    ...(options.signal ? [options.signal] : []),
  ]);
  const deadline = Math.min(
    Date.now() + Math.min(timeout, 120000),
    deadlineFor(options.signal) ?? Infinity,
  );
  bindDeadline(signal, deadline);
  const reason = () =>
    timerController.signal.aborted
      ? frameError('timeout', 'Atelier request timed out')
      : frameError('cancelled', 'Atelier request cancelled');
  if (signal.aborted) throw reason();
  if (deadline <= Date.now()) throw frameError('timeout', 'Atelier request timed out');
  const timer = setTimeout(() => timerController.abort(), deadline - Date.now());
  let rejectAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    rejectAbort = () => reject(reason());
    signal.addEventListener('abort', rejectAbort, { once: true });
  });
  try {
    return await Promise.race([run(signal), aborted]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', rejectAbort);
  }
}
