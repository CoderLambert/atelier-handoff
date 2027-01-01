/**
 * @file Persists accepted drawing snapshots after their source iframe closes.
 * @implementation Serializes writes by project, coalesces intermediate edits and makes reopening wait for the latest accepted save.
 * @updated 2027-01-01T02:20:00+08:00
 */
type Write = () => Promise<unknown>;
interface Job {
  next?: Write;
  done: Promise<void>;
}
const jobs = new Map<string, Job>();

export function currentSave(scope: string) {
  return jobs.get(scope)?.done;
}

export function saveLatest(scope: string, write: Write): Promise<void> {
  const current = jobs.get(scope);
  if (current) {
    current.next = write;
    return current.done;
  }
  const job: Job = { next: write, done: Promise.resolve() };
  jobs.set(scope, job);
  job.done = Promise.resolve().then(async () => {
    try {
      while (job.next) {
        const next = job.next;
        job.next = undefined;
        try {
          await next();
        } catch (error) {
          if (!job.next) throw error;
        }
      }
    } finally {
      jobs.delete(scope);
    }
  });
  return job.done;
}
